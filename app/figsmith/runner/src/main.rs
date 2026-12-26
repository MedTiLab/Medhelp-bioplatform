// Compile the pinned FigSmith Desktop implementation without its Tauri shell.
#[allow(dead_code)]
#[path = "../../../../reference/figsmith/apps/desktop/src-tauri/src/bridge.rs"]
mod bridge;
#[allow(dead_code)]
#[path = "../../../../reference/figsmith/apps/desktop/src-tauri/src/copilot.rs"]
mod copilot;
#[allow(dead_code)]
#[path = "../../../../reference/figsmith/apps/desktop/src-tauri/src/error.rs"]
mod error;
#[allow(dead_code)]
#[path = "../../../../reference/figsmith/apps/desktop/src-tauri/src/privacy.rs"]
mod privacy;
mod pathway;

// The bridge reports the desktop identity and asset scheme from lib.rs and protocol.rs.
const APP_IDENTIFIER: &str = "org.figsmith.desktop";
mod protocol {
    pub const FIGASSET_SCHEME: &str = "figasset";
}

use bridge::start_loopback_bridge;
use copilot::{
    default_cli_search_dirs, detect_providers_in_dirs, is_animate_mode, resolve_binary_in_dirs,
    run_copilot_prompt_with_mcp, CopilotPromptRequest, CopilotProvider, McpLaunchAuth,
};
use error::DesktopError;
use privacy::{PrivacyState, PrivacyTier};
use serde_json::{json, Value};
use std::{
    env,
    io::{self, Read},
    path::PathBuf,
};

fn supported(provider: CopilotProvider) -> bool {
    matches!(provider, CopilotProvider::Claude | CopilotProvider::Codex)
}

fn public_result(mut result: Value) -> Value {
    if let Some(fields) = result.as_object_mut() {
        fields.remove("binaryPath");
    }
    result
}

fn detect(tier: PrivacyTier, dirs: &[PathBuf]) -> Result<Value, DesktopError> {
    // Populate availability explicitly. A full upstream probe would also run
    // "ollama list" even though the web client does not offer Ollama here.
    let mut report = detect_providers_in_dirs(tier, "", None, &[]);
    report.providers.retain(|p| supported(p.provider));
    for p in &mut report.providers {
        p.available = resolve_binary_in_dirs(p.provider.binary_name(), dirs).is_some();
    }
    let mut response = serde_json::to_value(report)?;
    for p in response["providers"].as_array_mut().unwrap() {
        p.as_object_mut().unwrap().remove("binaryPath");
    }
    Ok(response)
}

fn run(req: CopilotPromptRequest, dirs: &[PathBuf]) -> Result<Value, DesktopError> {
    let provider = CopilotProvider::parse(&req.provider)?;
    if !supported(provider) {
        return Err(DesktopError::BadRequest("请选择 Codex 或 Claude。".into()));
    }
    let animate = is_animate_mode(req.mode.as_deref())?;
    let privacy = PrivacyState::default();
    if let Some(tier) = req.privacy_tier {
        privacy.set(PrivacyTier::strictest(privacy.get()?, tier))?;
    }
    let tier = privacy.get()?;

    // Validate before opening any socket or loading the icon corpus. None
    // selects the skill embedded by the pinned figsmith-cli crate.
    let mut check = req.clone();
    check.dry_run = true;
    let plan = run_copilot_prompt_with_mcp(
        &check,
        tier,
        "",
        None,
        None,
        dirs,
        &McpLaunchAuth::default(),
    )?;
    if req.dry_run {
        return Ok(public_result(serde_json::to_value(plan)?));
    }
    if plan.binary_path.is_none() {
        return Ok(json!({"code":"PROVIDER_NOT_FOUND","error":"没有找到指定的命令行工具。"}));
    }
    let packs = env::current_exe()?.with_file_name("packs");
    if !packs.join("pack-core-hero.fspack").is_file() || !packs.join("packs-index.json").is_file() {
        return Ok(json!({"code":"MISSING_PACK","error":"缺少 FigSmith 原生图标包。"}));
    }
    // Set before start_loopback_bridge creates its listener thread.
    env::set_var("FIGSMITH_PACK_DIR", packs);
    let runtime = tempfile::Builder::new()
        .prefix("figsmith-")
        .tempdir_in(env::current_dir()?)?;
    let dir = runtime.path();
    let handle = start_loopback_bridge(dir.to_owned(), 0, privacy)?;
    let synced = req
        .active_doc_json
        .as_deref()
        .map(|doc| handle.sync_document_from_ui(doc, req.active_doc_rev.unwrap_or(0)))
        .transpose()?;

    // As in FigSmith Desktop's copilot_run_prompt, animation edits are
    // restricted to one document and its motion tools by a per-run token.
    let mut before_motion = None;
    let scope = if animate {
        let (id, _) =
            synced.ok_or_else(|| DesktopError::BadRequest("制作动画前请先打开文档。".into()))?;
        let (doc, _) = handle
            .snapshot_doc(&id)
            .ok_or_else(|| DesktopError::ToolError("未读到当前画布。".into()))?;
        before_motion = Some((id.clone(), doc.motion));
        Some(handle.register_animate_scope(Some(id))?)
    } else {
        None
    };
    let handoff = handle.handoff_token();
    let auth = McpLaunchAuth {
        bearer_token: Some(
            scope
                .as_ref()
                .map(|s| s.token())
                .unwrap_or(handoff)
                .to_owned(),
        ),
        runtime_dir: Some(dir.to_owned()),
        extra_scrub_secrets: vec![handoff.to_owned()],
    };
    let revs = handle.snapshot_doc_revs();
    let mut response = run_copilot_prompt_with_mcp(
        &req,
        tier,
        &handle.info.mcp_http_url,
        None,
        Some(dir),
        dirs,
        &auth,
    )?;
    // Revoke before checking the motion snapshot. Dropping the scope waits
    // for in-flight scoped tool calls to finish.
    drop(scope);
    if let Some((id, original)) = before_motion {
        if let Some((doc, _)) = handle.snapshot_doc(&id) {
            let failed = response.timed_out || response.exit_code != Some(0);
            if doc.motion != original
                && (failed || !figsmith_core::motion::validate_motion(&doc).valid)
            {
                handle.restore_motion_snapshot(&id, original, "copilot_animate_rollback");
                response
                    .stderr
                    .push_str("\n动画未通过检查或未完成，已保留原动画。");
                if response.exit_code == Some(0) {
                    response.exit_code = Some(4);
                }
                return Ok(public_result(serde_json::to_value(response)?));
            }
        }
    }
    response.modified_docs = handle.collect_modified_docs_since(&revs);
    Ok(public_result(serde_json::to_value(response)?))
}

fn dispatch() -> Result<Value, DesktopError> {
    let args: Vec<_> = env::args().skip(1).collect();
    if matches!(args.as_slice(), [op] if op == "pathway") {
        return pathway::compose(io::stdin().lock());
    }
    let dirs: Vec<_> = default_cli_search_dirs()
        .into_iter()
        .filter(|p| p.is_absolute())
        .collect();
    match args.as_slice() {
        [op] if op == "detect" => return detect(PrivacyState::default().get()?, &dirs),
        [] => {}
        [op] if op == "run" => {}
        _ => return Err(DesktopError::BadRequest("只支持 detect、run 或 pathway。".into())),
    }
    const MAX_INPUT: u64 = 32 * 1024 * 1024;
    let mut input = Vec::new();
    io::stdin().take(MAX_INPUT + 1).read_to_end(&mut input)?;
    if input.len() as u64 > MAX_INPUT {
        return Err(DesktopError::BadRequest("请求超过 32 MiB。".into()));
    }
    run(serde_json::from_slice(&input)?, &dirs)
}

fn main() {
    let reply = dispatch().unwrap_or_else(|err| json!({"code":err.code(),"error":err.to_string()}));
    println!("{reply}");
}
