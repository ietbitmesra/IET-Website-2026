/**
 * Service to handle Google Sheet integration for event registrations.
 *
 * Supports forwarding submission data to Google Apps Script web apps,
 * webhooks, or third-party spreadsheet sync services.
 */

export async function forwardRegistrationToGoogleSheet(sheetUrl, event, formData) {
    if (!sheetUrl || typeof sheetUrl !== 'string') {
        return { attempted: false, reason: 'No sheet URL provided' };
    }

    const trimmedUrl = sheetUrl.trim();
    if (!trimmedUrl.startsWith('http://') && !trimmedUrl.startsWith('https://')) {
        return { attempted: false, reason: 'Invalid URL format' };
    }

    // Prepare payload
    const payload = {
        eventId: event.id,
        eventTitle: event.title,
        registeredAt: new Date().toISOString(),
        ...formData,
    };

    // If it's a Google Apps Script web app endpoint or webhook
    if (trimmedUrl.includes('script.google.com') || trimmedUrl.includes('webhook') || trimmedUrl.includes('sheetdb.io') || trimmedUrl.includes('make.com') || trimmedUrl.includes('zapier.com')) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 6000);

            const response = await fetch(trimmedUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json, text/plain, */*',
                },
                body: JSON.stringify(payload),
                signal: controller.signal,
            });

            clearTimeout(timeoutId);

            if (response.ok || response.status === 302 || response.status === 200) {
                return { attempted: true, success: true };
            }

            return { attempted: true, success: false, status: response.status };
        } catch (err) {
            console.warn(`[GoogleSheetSync] Forwarding failed for event ${event.id}:`, err.message);
            return { attempted: true, success: false, error: err.message };
        }
    }

    // If it is a direct Google Spreadsheet link (e.g. https://docs.google.com/spreadsheets/d/...)
    // Direct sheets require Apps Script Web App or OAuth credentials to write directly.
    return {
        attempted: false,
        reason: 'Direct spreadsheet URL stored. Deploy Google Apps Script Web App for real-time row auto-append, or export CSV to sheet.',
    };
}

export function generateGoogleAppsScriptSnippet(sheetUrl = '') {
    return `// ==========================================
// IET BIT Mesra - Event Registration Auto-Sync
// 1. Open your Google Sheet
// 2. Click Extensions > Apps Script
// 3. Paste this code and click Save (💾)
// 4. Click Deploy > New deployment > Select "Web app"
// 5. Execute as: "Me" | Who has access: "Anyone"
// 6. Copy the Web App URL and paste it into the event's Google Sheet link!
// ==========================================

function doPost(e) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    var data = JSON.parse(e.postData.contents);
    
    // Create header row if empty
    if (sheet.getLastRow() === 0) {
      var headers = Object.keys(data);
      sheet.appendRow(headers);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    }
    
    // Append submission row
    var row = [];
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    for (var i = 0; i < headers.length; i++) {
      var key = headers[i];
      row.push(data[key] !== undefined ? data[key] : "");
    }
    sheet.appendRow(row);
    
    return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;
}
