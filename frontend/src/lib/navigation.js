export function navigateTo(path) {
    if (window.location.pathname !== path) {
        window.history.pushState({}, '', path);
        window.dispatchEvent(new PopStateEvent('popstate'));
    }
    window.scrollTo(0, 0);
}
