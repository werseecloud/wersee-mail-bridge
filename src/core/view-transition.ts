type TransitionDocument = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => { finished: Promise<void> };
};

export async function transition(callback: () => void | Promise<void>): Promise<void> {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    await callback();
    return;
  }
  const documentWithTransition = document as TransitionDocument;
  if (!documentWithTransition.startViewTransition) {
    await callback();
    return;
  }
  await documentWithTransition.startViewTransition(callback).finished;
}
