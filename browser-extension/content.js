const BUTTON_ID = 'vnote-capture-button';
let button = null;
let hideTimer = null;

function ensureButton() {
  if (button) return button;
  button = document.createElement('button');
  button.id = BUTTON_ID;
  button.type = 'button';
  button.textContent = 'vnote';
  button.title = '翻译或加入 vnote Inbox';
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => {
    const text = getSelectionText();
    if (!text) return;
    chrome.runtime.sendMessage({
      type: 'open-capture',
      text,
      source: window.location.href,
    });
    hideButton();
  });
  document.documentElement.appendChild(button);
  return button;
}

function getSelectionText() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return '';
  return selection.toString().replace(/\s+/g, ' ').trim().slice(0, 5000);
}

function hideButton() {
  if (button) button.classList.remove('is-visible');
}

function isEditableTarget(target) {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('input, textarea, [contenteditable="true"]'));
}

function showForSelection() {
  const text = getSelectionText();
  if (!text || text.length > 5000) {
    hideButton();
    return;
  }
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) {
    hideButton();
    return;
  }
  const range = selection.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  if (!rect.width && !rect.height) {
    hideButton();
    return;
  }
  const element = ensureButton();
  const left = Math.min(Math.max(rect.left + rect.width / 2 - 24, 8), window.innerWidth - 72);
  const top = rect.top > 60 ? rect.top - 42 : rect.bottom + 8;
  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
  element.classList.add('is-visible');
}

function scheduleShow() {
  if (hideTimer) window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    hideTimer = null;
    const active = document.activeElement;
    if (active && isEditableTarget(active)) {
      hideButton();
      return;
    }
    showForSelection();
  }, 160);
}

document.addEventListener('mouseup', scheduleShow, true);
document.addEventListener('touchend', scheduleShow, true);
document.addEventListener('selectionchange', scheduleShow, true);
document.addEventListener('mousedown', (event) => {
  if (event.target === button) return;
  if (!getSelectionText()) hideButton();
}, true);
document.addEventListener('scroll', () => hideButton(), true);
window.addEventListener('resize', hideButton);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'get-selection') {
    sendResponse({ text: getSelectionText() });
    return true;
  }
  return false;
});
