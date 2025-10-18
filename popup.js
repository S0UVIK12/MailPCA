let isProcessing = false;
let lastInboxResults = [];

// Initialize clean state when popup opens
document.addEventListener('DOMContentLoaded', async () => {
    // Show initial empty state
    document.getElementById("currentEmailResults").innerHTML = 
        '<p class="no-results">Click Extract or Refresh to scan for PCA content.</p>';
    document.getElementById("inboxResults").innerHTML = 
        '<p class="no-results">Click Extract or Refresh to scan for PCA content.</p>';
    
    // Clear any existing cache
    chrome.storage.local.remove("lastPCAExtract");
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
        if (tab?.id) {
            chrome.tabs.sendMessage(tab.id, { type: "clearCache" });
        }
    });

    // Check calendar auth status
    await checkCalendarAuth();
});

// Check calendar authentication status
async function checkCalendarAuth() {
    try {
        const token = await calendarManager.getAuthToken();
        updateAuthStatus(!!token);
    } catch (error) {
        console.error('Auth check error:', error);
        updateAuthStatus(false);
    }
}

// Update authentication status UI
function updateAuthStatus(isAuthenticated) {
    const authStatus = document.getElementById('authStatus');
    const connectButton = document.getElementById('connectCalendar');
    
    if (isAuthenticated) {
        authStatus.textContent = 'Connected to Google Calendar';
        authStatus.className = 'auth-status authenticated';
        connectButton.textContent = 'Disconnect Calendar';
    } else {
        authStatus.textContent = 'Not connected to Google Calendar';
        authStatus.className = 'auth-status not-authenticated';
        connectButton.textContent = 'Connect Calendar';
    }
}

// Connect/Disconnect Calendar button handler
document.getElementById('connectCalendar').addEventListener('click', async () => {
    try {
        if (calendarManager.isAuthorized) {
            // Disconnect
            await chrome.identity.clearAllCachedAuthTokens();
            calendarManager.isAuthorized = false;
            updateAuthStatus(false);
        } else {
            // Connect
            await calendarManager.init();
            updateAuthStatus(calendarManager.isAuthorized);
        }
    } catch (error) {
        console.error('Calendar auth error:', error);
        updateAuthStatus(false);
    }
});

// Main extraction function
async function extractPCA(forceRefresh = false) {
    if (isProcessing) return;
    isProcessing = true;
    setLoading(true);

    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) {
            throw new Error("No active tab found.");
        }
        if (!tab.url?.includes("mail.google.com")) {
            throw new Error("Please open Gmail first.");
        }

        // Ensure Gmail is fully loaded
        try {
            await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: () => {
                    return new Promise((resolve) => {
                        if (document.readyState === 'complete') {
                            resolve();
                        } else {
                            window.addEventListener('load', resolve);
                        }
                    });
                }
            });
        } catch (err) {
            console.warn("Gmail load check failed:", err);
        }

        // Inject content script with retry logic
        let injectionSuccess = false;
        for (let i = 0; i < 3; i++) {
            try {
                await chrome.scripting.executeScript({
                    target: { tabId: tab.id },
                    files: ['contentScript.js']
                });
                injectionSuccess = true;
                break;
            } catch (err) {
                if (i === 2) throw new Error("Failed to inject content script. Please refresh Gmail and try again.");
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
        }

        if (!injectionSuccess) {
            throw new Error("Failed to inject content script after multiple attempts");
        }

        // Wait for content script to initialize
        await new Promise(resolve => setTimeout(resolve, 1000));

        // Now try to communicate with the content script
        const response = await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                reject(new Error("Request timed out. Please try again."));
            }, 15000); // 15 second timeout

            chrome.tabs.sendMessage(tab.id, { 
                type: "extractPCAFromAll",
                forceRefresh 
            }, (response) => {
                clearTimeout(timeout);
                if (chrome.runtime.lastError) {
                    reject(new Error("Failed to connect to Gmail page. Please refresh the page and try again."));
                } else if (!response) {
                    reject(new Error("Gmail did not respond. Try reloading the page."));
                } else {
                    resolve(response);
                }
            });
        });

        lastInboxResults = response.inbox || [];
        updateUI(response);
    } catch (error) {
        console.error("PCA Extractor Error:", error);
        document.getElementById("currentEmailResults").innerHTML = 
            `<p class="error">${error.message || "An unknown error occurred."}</p>`;
        document.getElementById("inboxResults").innerHTML = 
            `<p class="error">Please refresh the Gmail page and try again.</p>`;
    } finally {
        setLoading(false);
        isProcessing = false;
    }
}

// Helper: Clear all results
function clearAllResults() {
    lastInboxResults = [];
    document.getElementById("currentEmailResults").innerHTML = 
        '<p class="no-results">Click Extract or Refresh to scan for PCA content.</p>';
    document.getElementById("inboxResults").innerHTML = 
        '<p class="no-results">Click Extract or Refresh to scan for PCA content.</p>';
    chrome.storage.local.remove("lastPCAExtract");
    
    // Clear content script cache
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
        if (tab?.id) {
            chrome.tabs.sendMessage(tab.id, { type: "clearCache" });
        }
    });
}

// Button event listeners
document.getElementById("extractAllButton").addEventListener("click", () => extractPCA(false));
document.getElementById("refreshButton").addEventListener("click", async () => {
    clearAllResults();
    await extractPCA(true);
});

// CSV Export
document.getElementById("downloadCSV").addEventListener("click", () => {
    if (!lastInboxResults.length) {
        alert("No results to download.");
        return;
    }

    const csvRows = ["Index,Sender,Subject,Date,Snippet"];
    lastInboxResults.forEach(item => {
        csvRows.push(
            `${item.index},"${escapeCsv(item.sender)}","${escapeCsv(item.subject)}","${escapeCsv(item.date || '')}","${escapeCsv(item.snippet)}"`
        );
    });

    downloadFile("pca_inbox_results.csv", csvRows.join("\n"));
});

// Helper: Escape CSV values
function escapeCsv(str) {
    if (str === null || str === undefined) return "";
    return String(str).replace(/"/g, '""').replace(/\n/g, " ");
}

// Helper: Download file
function downloadFile(filename, text) {
    const blob = new Blob([text], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

// Helper: Update UI with results
function updateUI({ currentEmail = [], inbox = [] }) {
    document.getElementById("currentEmailResults").innerHTML = currentEmail.length
        ? currentEmail.map((t, i) => `
            <div class="result-item">
                <p>Match ${i + 1}: ${t}</p>
            </div>
        `).join("")
        : `<p class="no-results">No PCA found in this email.</p>`;

    document.getElementById("inboxResults").innerHTML = inbox.length
        ? inbox.map(item => `
            <div class="result-item">
                <p><span>#${item.index}:</span> ${item.subject}</p>
                <p>From: ${item.sender}</p>
                ${item.date ? `
                    <p>Date: <span class="date-value">${item.date}</span>
                    ${calendarManager.isAuthorized ? `
                        <button class="calendar-button" onclick="addToCalendar(${item.index - 1})">Add to Calendar</button>
                    ` : ''}
                    </p>
                ` : ''}
                <p class="snippet-text">Snippet: ${item.snippet}</p>
            </div>
        `).join("")
        : `<p class="no-results">No PCA in inbox.</p>`;
}

// Helper: Toggle loading state
function setLoading(isLoading) {
    const extractBtn = document.getElementById("extractAllButton");
    const refreshBtn = document.getElementById("refreshButton");
    const downloadBtn = document.getElementById("downloadCSV");
    
    extractBtn.textContent = isLoading ? "⏳ Scanning..." : "Extract PCA from Email & Inbox";
    refreshBtn.textContent = isLoading ? "⏳ Scanning..." : "Clear & Refresh";
    
    extractBtn.disabled = isLoading;
    refreshBtn.disabled = isLoading;
    downloadBtn.disabled = isLoading || lastInboxResults.length === 0;
}

// Add to calendar function
async function addToCalendar(index) {
    if (!calendarManager.isAuthorized) {
        alert('Please connect to Google Calendar first');
        return;
    }

    const item = lastInboxResults[index];
    if (!item) {
        alert('Item not found');
        return;
    }

    try {
        const result = await calendarManager.addToCalendar(item);
        if (result.success) {
            alert('Event added to calendar successfully!');
        } else {
            alert('Failed to add event: ' + result.error);
        }
    } catch (error) {
        console.error('Calendar error:', error);
        alert('Failed to add event to calendar');
    }
}