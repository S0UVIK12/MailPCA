// Prevent duplicate initialization
if (window.pcaExtractorInitialized) {
    console.log("PCA Extractor content script already initialized");
} else {
    window.pcaExtractorInitialized = true;

    const getText = (el) => el?.textContent.trim() || "";

    // Improved PCA matching (supports hyphenated words, case-insensitive)
    const extractSentencesWithPCA = (text) => {
        const regex = /([^.?!]*?\bPCA[\w-]*\b[^.?!]*[.?!])/gi;
        return [...new Set(text.match(regex) || [])];
    };

    // Date extraction function with comprehensive pattern matching
    function extractDateFromText(text) {
        // Try to match various date formats
        const datePatterns = [
            // ISO format: YYYY-MM-DD
            /\b(\d{4}-\d{2}-\d{2})\b/,
            // MM/DD/YYYY or DD/MM/YYYY
            /\b(\d{1,2}[-\/\.]\d{1,2}[-\/\.]\d{2,4})\b/,
            // Month DD, YYYY
            /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})\b/i,
            // DD Month YYYY
            /\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+\d{4})\b/i,
            // Today, Yesterday, Tomorrow
            /\b(Today|Yesterday|Tomorrow)\b/i,
            // Relative time (e.g., "2 hours ago", "5 minutes ago")
            /\b(\d+\s+(?:second|minute|hour|day|week|month|year)s?\s+ago)\b/i,
            // Month DD (current year implied)
            /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?)\b/i,
            // DD Month (current year implied)
            /\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*)\b/i
        ];
        
        for (const pattern of datePatterns) {
            const match = text.match(pattern);
            if (match) {
                // For relative dates, convert to actual date
                if (match[1].toLowerCase() === 'today') {
                    return new Date().toLocaleDateString();
                } else if (match[1].toLowerCase() === 'yesterday') {
                    const date = new Date();
                    date.setDate(date.getDate() - 1);
                    return date.toLocaleDateString();
                } else if (match[1].toLowerCase() === 'tomorrow') {
                    const date = new Date();
                    date.setDate(date.getDate() + 1);
                    return date.toLocaleDateString();
                } else if (match[1].toLowerCase().includes('ago')) {
                    return convertRelativeDate(match[1]);
                }
                return match[1];
            }
        }
        
        return "";
    }

    // Helper function to convert relative dates
    function convertRelativeDate(relativeDate) {
        const parts = relativeDate.toLowerCase().split(' ');
        const amount = parseInt(parts[0]);
        const unit = parts[1];
        
        const date = new Date();
        switch(unit) {
            case 'second':
            case 'seconds':
                date.setSeconds(date.getSeconds() - amount);
                break;
            case 'minute':
            case 'minutes':
                date.setMinutes(date.getMinutes() - amount);
                break;
            case 'hour':
            case 'hours':
                date.setHours(date.getHours() - amount);
                break;
            case 'day':
            case 'days':
                date.setDate(date.getDate() - amount);
                break;
            case 'week':
            case 'weeks':
                date.setDate(date.getDate() - (amount * 7));
                break;
            case 'month':
            case 'months':
                date.setMonth(date.getMonth() - amount);
                break;
            case 'year':
            case 'years':
                date.setFullYear(date.getFullYear() - amount);
                break;
        }
        
        return date.toLocaleDateString();
    }

    // Word-wise snippet analysis for better date extraction
    function analyzeSnippet(snippet) {
        const words = snippet.split(/\s+/);
        let extractedDate = "";
        
        // First try to extract date from the full snippet
        extractedDate = extractDateFromText(snippet);
        if (extractedDate) {
            return { words, extractedDate };
        }
        
        // Check each word and small groups of words for date patterns
        for (let i = 0; i < words.length; i++) {
            // Check individual words
            const dateFromWord = extractDateFromText(words[i]);
            if (dateFromWord) {
                extractedDate = dateFromWord;
                break;
            }
            
            // Check pairs of words
            if (i < words.length - 1) {
                const dateFromPair = extractDateFromText(`${words[i]} ${words[i+1]}`);
                if (dateFromPair) {
                    extractedDate = dateFromPair;
                    break;
                }
            }
            
            // Check triplets of words
            if (i < words.length - 2) {
                const dateFromTriplet = extractDateFromText(`${words[i]} ${words[i+1]} ${words[i+2]}`);
                if (dateFromTriplet) {
                    extractedDate = dateFromTriplet;
                    break;
                }
            }
        }
        
        return {
            words,
            extractedDate
        };
    }

    // Cache email bodies to avoid repeated scans
    function extractPCAFromOpenEmail() {
        const emailBodies = Array.from(document.querySelectorAll(".a3s")).filter(el => 
            !el.closest("[aria-hidden='true']") && el.textContent.trim().length > 0
        );
        return emailBodies.flatMap(el => extractSentencesWithPCA(el.textContent));
    }

    // Optimized inbox scan with date extraction
    function extractPCAFromInbox() {
        return Array.from(document.querySelectorAll("tr.zA")).map((row, index) => {
            const subject = getText(row.querySelector(".y6"));
            const snippet = getText(row.querySelector(".y2"));
            const fullText = `${subject} ${snippet}`;
            
            if (/\bPCA[\w-]*\b/i.test(fullText)) {
                const snippetAnalysis = analyzeSnippet(snippet);
                // Also check subject for date if not found in snippet
                const subjectAnalysis = extractDateFromText(subject);
                const extractedDate = snippetAnalysis.extractedDate || subjectAnalysis || "";
                
                return {
                    index: index + 1,
                    sender: getText(row.querySelector(".yW")) || "Unknown",
                    subject,
                    snippet,
                    date: extractedDate
                };
            }
            return null;
        }).filter(Boolean);
    }

    // Message listener with improved caching
    let cachedResults = null;
    let lastRefresh = 0;
    const CACHE_DURATION = 5000; // 5 seconds

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message.type === "clearCache") {
            cachedResults = null;
            lastRefresh = 0;
            sendResponse({ success: true });
            return false; // No async response needed
        }
        
        if (message.type === "extractPCAFromAll") {
            const now = Date.now();
            
            // Always clear cache on force refresh
            if (message.forceRefresh) {
                cachedResults = null;
                lastRefresh = 0;
            }
            
            // Clear cache if it's stale or force refresh is requested
            if (message.forceRefresh || !cachedResults || (now - lastRefresh > CACHE_DURATION)) {
                try {
                    cachedResults = {
                        currentEmail: extractPCAFromOpenEmail(),
                        inbox: extractPCAFromInbox()
                    };
                    lastRefresh = now;
                } catch (error) {
                    console.error("Error during extraction:", error);
                    sendResponse({ error: "Failed to extract data" });
                    return false;
                }
            }
            
            sendResponse(cachedResults);
            return false; // No async response needed
        }
        
        return false; // No async response needed
    });
}
