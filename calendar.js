// Google Calendar integration
class CalendarManager {
    constructor() {
        this.isAuthorized = false;
        this.init();
    }

    async init() {
        try {
            const token = await this.getAuthToken();
            this.isAuthorized = !!token;
        } catch (error) {
            console.error('Calendar auth error:', error);
            this.isAuthorized = false;
        }
    }

    async getAuthToken() {
        return new Promise((resolve, reject) => {
            chrome.identity.getAuthToken({ interactive: true }, (token) => {
                if (chrome.runtime.lastError) {
                    reject(chrome.runtime.lastError);
                } else {
                    resolve(token);
                }
            });
        });
    }

    async createCalendarEvent(eventData) {
        if (!this.isAuthorized) {
            await this.init();
        }

        const token = await this.getAuthToken();
        if (!token) {
            throw new Error('Not authorized to access Google Calendar');
        }

        const response = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                summary: eventData.title,
                description: eventData.description,
                start: {
                    dateTime: eventData.startTime,
                    timeZone: 'UTC'
                },
                end: {
                    dateTime: eventData.endTime,
                    timeZone: 'UTC'
                },
                reminders: {
                    useDefault: true
                }
            })
        });

        if (!response.ok) {
            throw new Error('Failed to create calendar event');
        }

        return await response.json();
    }

    async addToCalendar(pcaItem) {
        try {
            if (!pcaItem.date) {
                throw new Error('No date found in the PCA item');
            }

            // Convert the extracted date to ISO format
            const eventDate = new Date(pcaItem.date);
            if (isNaN(eventDate.getTime())) {
                throw new Error('Invalid date format');
            }

            const startTime = new Date(eventDate);
            const endTime = new Date(eventDate);
            endTime.setHours(endTime.getHours() + 1); // 1-hour event

            const eventData = {
                title: `PCA: ${pcaItem.subject}`,
                description: `PCA found in email from ${pcaItem.sender}\n\nSnippet: ${pcaItem.snippet}`,
                startTime: startTime.toISOString(),
                endTime: endTime.toISOString()
            };

            const result = await this.createCalendarEvent(eventData);
            return {
                success: true,
                eventId: result.id,
                htmlLink: result.htmlLink
            };
        } catch (error) {
            console.error('Error adding to calendar:', error);
            return {
                success: false,
                error: error.message
            };
        }
    }
}

// Export the calendar manager
const calendarManager = new CalendarManager(); 