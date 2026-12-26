import { findHost } from './bridge';

// Stands where each tool had its logo. Inside the platform the fixed bar above the page already
// has the way back, so this takes no room; it is a plain link when a tool page is opened on its own.
class ReturnSlot extends HTMLElement {
  private view = this.attachShadow({ mode: 'open' });

  connectedCallback() {
    if (this.view.childNodes.length) return;
    this.classList.add('bp-tools');
    const style = document.createElement('style');
    style.textContent = `
      :host { display:inline-flex; width:68px; height:27px; flex:none; vertical-align:middle; }
      a { display:flex; align-items:center; justify-content:center; width:62px;
        background:Canvas; color:CanvasText; border:1px solid #858b9845; border-radius:6px;
        text-decoration:none; font:500 13px system-ui,sans-serif }
    `;
    this.view.append(style);
    if (findHost()) {
      style.textContent = ':host { display:none!important }';
    } else {
      const link = document.createElement('a');
      link.href = '../';
      link.textContent = '← 返回';
      link.setAttribute('aria-label', '返回首页');
      this.view.append(link);
    }
  }
}

if (!customElements.get('bp-tools')) customElements.define('bp-tools', ReturnSlot);
