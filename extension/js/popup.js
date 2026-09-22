// Popup script for Reader Buddy
// Handles the extension popup interface

document.addEventListener('DOMContentLoaded', async () => {
  const statusDiv = document.getElementById('status');
  const readButton = document.getElementById('read-selection');
  const stopButton = document.getElementById('stop-reading');
  
  // Check backend status
  const response = await chrome.runtime.sendMessage({ action: 'checkBackend' });
  if (response && response.status === 'ok') {
    statusDiv.textContent = 'Backend connected ✓';
    statusDiv.style.color = '#4CAF50';
  } else {
    statusDiv.textContent = 'Backend not running ✗';
    statusDiv.style.color = '#f44336';
    readButton.disabled = true;
  }
  
  // Read selected text button
  readButton.addEventListener('click', async () => {
    // Get active tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    // Get selected text from content script
    chrome.tabs.sendMessage(tab.id, { action: 'getSelectedText' }, (response) => {
      if (response && response.text) {
        chrome.runtime.sendMessage({
          action: 'readText',
          text: response.text,
          tabId: tab.id
        });
        statusDiv.textContent = 'Reading...';
        window.close(); // Close popup
      } else {
        statusDiv.textContent = 'No text selected';
        statusDiv.style.color = '#ff9800';
      }
    });
  });
  
  // Stop reading button
  stopButton.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'stopReading' });
    statusDiv.textContent = 'Stopped';
    window.close(); // Close popup
  });
});
