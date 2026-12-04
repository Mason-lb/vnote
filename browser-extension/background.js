const VNOTE_URL = 'http://127.0.0.1:8787/';

function openCapture(text, source) {
  const value = (text || '').trim();
  if (!value) return;
  const params = new URLSearchParams();
  params.set('capture', value.slice(0, 5000));
  if (source) params.set('source', String(source).slice(0, 1500));
  chrome.tabs.create({ url: `${VNOTE_URL}?${params.toString()}` });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'vnote-capture',
    title: 'vnote：翻译 / 加入 Inbox',
    contexts: ['selection'],
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== 'vnote-capture') return;
  openCapture(info.selectionText, info.pageUrl || tab?.url);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'capture-selection') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'get-selection' });
    openCapture(response?.text, tab.url);
  } catch {
    openCapture('', tab.url);
  }
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) {
    chrome.tabs.create({ url: VNOTE_URL });
    return;
  }
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'get-selection' });
    if (response?.text) openCapture(response.text, tab.url);
    else chrome.tabs.create({ url: VNOTE_URL });
  } catch {
    chrome.tabs.create({ url: VNOTE_URL });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'open-capture') {
    openCapture(message.text, message.source);
    sendResponse({ ok: true });
    return true;
  }
  return false;
});
