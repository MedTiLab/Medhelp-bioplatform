// Reuse FigSmith's own semantic layout and canonical encoder. No CLI providers,
// loopback listener, user configuration, or existing documents are involved.
use crate::DesktopError;
use figsmith_cli::{catalog::Catalog, harness, registry, tools::Harness, workspace::Workspace};
use figsmith_core::{biosuite::PrivacyPolicy, io::encode_plain};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{env, io::Read};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Pathway {
    title: String,
    nodes: Vec<Value>,
    edges: Vec<Edge>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Edge {
    from: String,
    to: String,
    kind: String,
}

pub fn compose(reader: impl Read) -> Result<Value, DesktopError> {
    const MAX: u64 = 256 * 1024;
    let mut bytes = Vec::new();
    reader.take(MAX + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX {
        return Ok(json!({"ok":false,"reason":"budget"}));
    }
    let Ok(Pathway {
        title,
        nodes,
        edges,
    }) = serde_json::from_slice(&bytes)
    else {
        return Ok(json!({"ok":false,"reason":"schema"}));
    };
    if nodes.is_empty()
        || nodes.len() > 64
        || edges.len() > 128
        || title.trim().is_empty()
        || title.chars().count() > 256
        || title.chars().any(char::is_control)
    {
        return Ok(json!({"ok":false,"reason":"schema"}));
    }
    let mut nonce = [0u8; 16];
    getrandom::fill(&mut nonce)
        .map_err(|_| DesktopError::ToolError("无法分配画板编号。".into()))?;
    let id = format!("pathway-{:032x}", u128::from_be_bytes(nonce));
    let links: Vec<_> = edges
        .iter()
        .enumerate()
        .map(|(i, edge)| {
            json!({
                "id":format!("{id}-{i}"), "from":edge.from, "to":edge.to,
                "kind":edge.kind, "phosphorylation":false
            })
        })
        .collect();
    let mut request = json!({
        "v":1,"macro":"compose_pathway_scaffold","documentId":id,"rev":null,
        "preset":"nature-2col","heightMm":120,"marginMm":5,"gapMm":2,
        "target":{"format":"svg","dpi":null},"zeroOnly":false,
        "content":{"kind":"pathway","nodes":nodes,"edges":links}
    });
    // Reject malformed proposals before loading the full catalog.
    if let Err(issue) = registry::validate_harness("pathwayIn", &request) {
        return Ok(json!({"ok":false,"reason":"schema","pointer":issue.pointer}));
    }
    let pack = env::current_exe()?
        .with_file_name("packs")
        .join("pack-core-hero.fspack");
    let catalog = Catalog::discover(&[pack]);
    if catalog.is_empty() {
        return Ok(json!({"ok":false,"reason":"asset","code":"MISSING_PACK"}));
    }
    let dir = tempfile::tempdir()?;
    let mut h = Harness::new(
        Workspace::new(dir.path()),
        catalog,
        PrivacyPolicy::default(),
    );
    // The CLI only tries the two closest ports. If even the larger
    // artboard fails, leave the specific unresolved edges for the web
    // editor's native connector tool. The editor checks every endpoint
    // before committing the result.
    let mut result = harness::compose(&mut h, &request);
    for height in [150, 174] {
        if result["reason"] != "route" && result["reason"] != "fit" {
            break;
        }
        request["heightMm"] = json!(height);
        result = harness::compose(&mut h, &request);
    }
    while result["reason"] == "route" {
        let index = result["pointer"]
            .as_str()
            .and_then(|p| p.strip_prefix("/content/edges/"))
            .and_then(|v| v.parse::<usize>().ok());
        let Some(edges) = request["content"]["edges"].as_array_mut() else {
            break;
        };
        let Some(i) = index.filter(|&i| i < edges.len() && edges.len() > 1) else {
            break;
        };
        edges.remove(i);
        result = harness::compose(&mut h, &request);
    }
    if result["ok"] != true {
        return Ok(result);
    }
    let Ok(branch) = h.branch(&id) else {
        return Ok(json!({"ok":false,"reason":"document"}));
    };
    let mut doc = branch.doc.clone();
    doc.title = title;
    let Ok(encoded) = encode_plain(&doc) else {
        return Ok(json!({"ok":false,"reason":"validate"}));
    };
    let serialized = String::from_utf8(encoded)
        .map_err(|_| DesktopError::ToolError("无法读取原生画板。".into()))?;
    Ok(
        json!({"ok":true,"docJson":serialized,"deferred":links.len()-request["content"]["edges"].as_array().unwrap().len()}),
    )
}
