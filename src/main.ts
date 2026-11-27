import '@fortawesome/fontawesome-free/css/all.min.css';
import '../css/style.css';
import { init as appInit } from './app';
import { startAuth } from './auth';

document.addEventListener('DOMContentLoaded', () => {
    startAuth().then(() => {
        if (!import.meta.env.PROD || !document.querySelector('#authGate:not([hidden])')) appInit();
    });
});
