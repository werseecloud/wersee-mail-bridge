export async function transition(callback) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        await callback();
        return;
    }
    const documentWithTransition = document;
    if (!documentWithTransition.startViewTransition) {
        await callback();
        return;
    }
    await documentWithTransition.startViewTransition(callback).finished;
}
//# sourceMappingURL=view-transition.js.map