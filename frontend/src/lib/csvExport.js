import { API_BASE_URL } from './api';

export async function downloadAuthenticatedCsv(endpoint, fallbackFilename = 'registrations.csv') {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: 'GET',
        credentials: 'include',
    });

    if (!response.ok) {
        let message = `Failed to export CSV (status ${response.status})`;
        try {
            const data = await response.json();
            if (data?.message) message = data.message;
        } catch {
            // Keep fallback message when response body is not JSON
        }
        const error = new Error(message);
        error.status = response.status;
        throw error;
    }

    const disposition = response.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] || fallbackFilename;

    const blob = await response.blob();
    const objectUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(objectUrl);
}
