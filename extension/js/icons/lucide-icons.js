// Bundled Lucide Icons for Reader Buddy Extension
// Icons are from lucide.dev. See LICENSE for the Lucide and Feather notices.

const createIcon = (pathData, size = 24) => {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${pathData}</svg>`;
};

// Icon definitions
const icons = {
  // Play icon
  play: () => createIcon('<polygon points="5 3 19 12 5 21 5 3"></polygon>'),
  
  // Pause icon
  pause: () => createIcon('<rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect>'),
  
  // Stop icon (square)
  square: () => createIcon('<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>'),
  
  // X (close) icon
  x: () => createIcon('<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>'),
  
  // Minimize icon
  minus: () => createIcon('<line x1="5" y1="12" x2="19" y2="12"></line>'),
  
  // Maximize icon
  maximize2: () => createIcon('<polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line>'),
  
  // Skip backward icon
  skipBack: () => createIcon('<polygon points="19 20 9 12 19 4 19 20"></polygon><line x1="5" y1="19" x2="5" y2="5"></line>'),
  
  // Skip forward icon
  skipForward: () => createIcon('<polygon points="5 4 15 12 5 20 5 4"></polygon><line x1="19" y1="5" x2="19" y2="19"></line>'),
  
  // Grip (drag handle) icon
  gripVertical: () => createIcon('<circle cx="9" cy="12" r="1"></circle><circle cx="9" cy="5" r="1"></circle><circle cx="9" cy="19" r="1"></circle><circle cx="15" cy="12" r="1"></circle><circle cx="15" cy="5" r="1"></circle><circle cx="15" cy="19" r="1"></circle>'),
  
  // Volume icon
  volume2: () => createIcon('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>'),
  
  // Loader (for loading state)
  loader: () => createIcon('<line x1="12" y1="2" x2="12" y2="6"></line><line x1="12" y1="18" x2="12" y2="22"></line><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line><line x1="2" y1="12" x2="6" y2="12"></line><line x1="18" y1="12" x2="22" y2="12"></line><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line>'),
  
  // Shield icon (for branding)
  shield: () => createIcon('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>'),
  
  // Check icon (for shield)
  shieldCheck: () => createIcon('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><polyline points="9 12 12 15 16 10"></polyline>'),
  
  // Settings icon
  settings: () => createIcon('<circle cx="12" cy="12" r="3"></circle><path d="M12 1v6m0 6v6m4.22-10.22l4.24-4.24m-4.24 14.14l4.24 4.24M20 12h6m-22 0h6m-2.22 4.22l-4.24 4.24m4.24-14.14l-4.24-4.24"></path>'),
  
  // Wifi off icon (for disconnected state)
  wifiOff: () => createIcon('<line x1="1" y1="1" x2="23" y2="23"></line><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"></path><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"></path><path d="M10.71 5.05A16 16 0 0 1 22.58 9"></path><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line>'),
  
  // Wifi icon (for connected state)
  wifi: () => createIcon('<path d="M5 12.55a11 11 0 0 1 14.08 0"></path><path d="M1.42 9a16 16 0 0 1 21.16 0"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line>'),
  
  // Alert circle (for errors)
  alertCircle: () => createIcon('<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line>'),
  
  // Info icon
  info: () => createIcon('<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line>'),
  
  // Check circle (for success)
  checkCircle: () => createIcon('<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline>'),
  
  // Speed/gauge icon
  gauge: () => createIcon('<path d="M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20z"></path><path d="M12 12l4-4"></path><circle cx="12" cy="12" r="1"></circle>'),
  
  // More horizontal (ellipsis)
  moreHorizontal: () => createIcon('<circle cx="12" cy="12" r="1"></circle><circle cx="19" cy="12" r="1"></circle><circle cx="5" cy="12" r="1"></circle>'),

  // Chevron down (for collapsible sections)
  chevronDown: () => createIcon('<polyline points="6 9 12 15 18 9"></polyline>'),

  // Settings 2 (sliders icon)
  settings2: () => createIcon('<path d="M20 7h-9"></path><path d="M14 17H5"></path><circle cx="17" cy="17" r="3"></circle><circle cx="7" cy="7" r="3"></circle>'),

  // Trash 2 (delete icon)
  trash2: () => createIcon('<polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line>')
};

// Helper function to create icon with custom attributes
const createIconElement = (iconName, attributes = {}) => {
  const iconFunc = icons[iconName];
  if (!iconFunc) {
    console.warn(`Icon "${iconName}" not found`);
    return '';
  }
  
  let svgString = iconFunc();
  
  // Add custom attributes
  Object.entries(attributes).forEach(([key, value]) => {
    if (key === 'size') {
      svgString = svgString.replace(/width="\d+"/, `width="${value}"`);
      svgString = svgString.replace(/height="\d+"/, `height="${value}"`);
    } else if (key === 'class') {
      svgString = svgString.replace('<svg', `<svg class="${value}"`);
    } else {
      svgString = svgString.replace('<svg', `<svg ${key}="${value}"`);
    }
  });
  
  return svgString;
};

// Export for use in extension
window.lucideIcons = {
  icons,
  createIconElement,
  // Convenience methods for commonly used icons
  getPlayIcon: (size = 24) => createIconElement('play', { size }),
  getPauseIcon: (size = 24) => createIconElement('pause', { size }),
  getStopIcon: (size = 24) => createIconElement('square', { size }),
  getCloseIcon: (size = 24) => createIconElement('x', { size }),
  getMinimizeIcon: (size = 24) => createIconElement('minus', { size }),
  getMaximizeIcon: (size = 24) => createIconElement('maximize2', { size }),
  getLoaderIcon: (size = 24) => createIconElement('loader', { size, class: 'lucide-spin' }),
  getDragIcon: (size = 24) => createIconElement('gripVertical', { size }),
  getShieldIcon: (size = 24) => createIconElement('shieldCheck', { size })
};