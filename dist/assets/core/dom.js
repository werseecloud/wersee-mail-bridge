export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;',
    })[character] ?? character);
}
export function stripHtml(value) {
    return String(value ?? '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
export function queryRequired(root, selector) {
    const node = root.querySelector(selector);
    if (!node)
        throw new Error(`Required element is missing: ${selector}`);
    return node;
}
export function emit(name, detail) {
    window.dispatchEvent(new CustomEvent(name, { detail }));
}
export function on(name, listener) {
    const handler = (event) => listener(event.detail);
    window.addEventListener(name, handler);
    return () => window.removeEventListener(name, handler);
}
export function setText(element, text) {
    if (element)
        element.textContent = text;
}
export function parseAddresses(value) {
    return [...new Set(value.split(/[;,]/).map((part) => part.trim().toLowerCase()).filter(Boolean))];
}
//# sourceMappingURL=dom.js.map