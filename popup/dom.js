export function createElements(root = document) {
  const query = (selector) => root.querySelector(selector);
  const queryAll = (selector) => root.querySelectorAll(selector);
  const getById = (id) => (typeof root.getElementById === 'function'
    ? root.getElementById(id)
    : root.querySelector(`#${id}`));

  const isEventInsideSelector = (event, selector) => {
    const path = typeof event?.composedPath === 'function' ? event.composedPath() : [];
    if (path.length > 0) {
      return path.some((node) => node?.matches?.(selector));
    }

    return Boolean(event?.target?.closest?.(selector));
  };

  return {
    query,
    queryAll,
    getById,
    isEventInsideSelector
  };
}
