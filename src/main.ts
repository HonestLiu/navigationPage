import '@fortawesome/fontawesome-free/css/all.min.css';
import '../css/style.css';
import { api } from './store';
import { init as appInit } from './app';
import { startAuth } from './auth';

document.addEventListener('DOMContentLoaded', () => {
    // Render from the local cache immediately. Auth verification and cloud refresh
    // continue in the background, without holding the first paint on network I/O.
    void startAuth();
    void appInit().then(() => {
        void api.refresh?.();
        if (import.meta.env.PROD && 'serviceWorker' in navigator) {
            void navigator.serviceWorker.register('/sw.js').catch(error => console.warn('Offline shell cache unavailable.', error));
        }
    });
});
