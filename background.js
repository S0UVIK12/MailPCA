// Required for Manifest V3
chrome.runtime.onInstalled.addListener(() => {
  console.log("PCA Extractor installed");
});

// Handle authentication and token management
let authToken = null;

// Get auth token
async function getAuthToken(interactive = true) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, (token) => {
      if (chrome.runtime.lastError) {
        reject(chrome.runtime.lastError);
      } else {
        authToken = token;
        resolve(token);
      }
    });
  });
}

// Clear auth token
async function clearAuthToken(token) {
  return new Promise((resolve, reject) => {
    chrome.identity.removeCachedAuthToken({ token }, () => {
      if (chrome.runtime.lastError) {
        reject(chrome.runtime.lastError);
      } else {
        authToken = null;
        resolve();
      }
    });
  });
}

// Check auth status
async function checkAuthStatus() {
  try {
    await getAuthToken(false);
    return { signedIn: true };
  } catch (error) {
    return { signedIn: false, error: error.message };
  }
}

// Add event to Google Calendar
async function addToCalendar(eventDetails) {
  try {
    // Get a fresh token
    const token = await getAuthToken();
    
    // Format the date correctly for Google Calendar API
    const eventDate = new Date(eventDetails.date);
    const formattedStart = eventDate.toISOString();
    
    // End time (default to 1 hour after start)
    const endDate = new Date(eventDate);
    endDate.setHours(endDate.getHours() + 1);
    const formattedEnd = endDate.toISOString();
    
    // Build calendar event
    const event = {
      summary: "PCA Exam Reminder: " + eventDetails.title,
      description: eventDetails.description,
      start: {
        dateTime: formattedStart,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
      },
      end: {
        dateTime: formattedEnd,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
      },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'email', minutes: 24 * 60 }, // 1 day before
          { method: 'popup', minutes: 60 } // 1 hour before
        ]
      }
    };
    
    // Call Google Calendar API
    const response = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(event)
    });
    
    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error.message || 'Failed to create calendar event');
    }
    
    const data = await response.json();
    return { success: true, eventId: data.id, htmlLink: data.htmlLink };
  } catch (error) {
    console.error('Calendar API Error:', error);
    return { success: false, error: error.message };
  }
}

// Handle messages from popup or content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message.type === 'auth-status') {
      sendResponse(await checkAuthStatus());
    } 
    else if (message.type === 'sign-in') {
      try {
        await getAuthToken(true);
        sendResponse({ success: true });
      } catch (error) {
        sendResponse({ success: false, error: error.message });
      }
    } 
    else if (message.type === 'sign-out') {
      try {
        await clearAuthToken(authToken);
        sendResponse({ success: true });
      } catch (error) {
        sendResponse({ success: false, error: error.message });
      }
    }
    else if (message.type === 'add-to-calendar') {
      const result = await addToCalendar(message.eventDetails);
      sendResponse(result);
    }
  })();
  return true; // Keep message channel open for async response
});