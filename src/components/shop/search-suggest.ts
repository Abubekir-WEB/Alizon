// Search as you type for the header's search field. Loaded by the tour loader
// on the first focus of the field, so it costs nothing until then (DESIGN.md
// §8). Plain DOM, no React: the field stays the server-rendered GET form, and
// without JavaScript it is just that. ARIA combobox: arrow keys move through
// the suggestions, Enter opens one (or searches, with none chosen), Escape
// closes the list. Every text comes from /api/search/suggest, already
// translated; names are set as text, never as HTML.

type Product = { name: string; size: string; price: string; href: string; image: string | null };
type Category = { name: string; href: string };
type Answer = {
  products: Product[];
  categories: Category[];
  labels?: { list: string; products: string; categories: string };
  status: string;
};

const DEBOUNCE_MS = 200;
const MIN_LETTERS = 2;
const attached = new WeakSet<HTMLInputElement>();
let lists = 0;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function attachSuggestions(input: HTMLInputElement, locale: string, navigate: (href: string) => void): void {
  const form = input.form;
  if (!form || attached.has(input)) return;
  attached.add(input);

  const listId = `search-suggest-${++lists}`;
  const list = element(
    'div',
    'absolute inset-x-0 top-full z-30 mt-1 max-h-[60vh] overflow-y-auto rounded-md border border-outline-variant bg-surface py-1',
  );
  list.id = listId;
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  const status = element('div', 'sr-only');
  status.setAttribute('role', 'status');
  form.classList.add('relative');
  form.append(list, status);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', listId);
  input.setAttribute('aria-expanded', 'false');

  const cache = new Map<string, Answer>();
  let options: HTMLAnchorElement[] = [];
  let active = -1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;

  function setActive(index: number) {
    active = index;
    options.forEach((option, i) => option.setAttribute('aria-selected', String(i === index)));
    const option = options[index];
    if (option) {
      input.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    setActive(-1);
  }

  function open() {
    if (options.length === 0) return;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function option(href: string) {
    const link = element(
      'a',
      'flex min-h-12 items-center gap-3 px-3 py-1 text-on-surface hover:bg-surface-container-low aria-selected:bg-surface-container-low aria-selected:outline-2 aria-selected:-outline-offset-2 aria-selected:outline-primary',
    );
    link.href = href;
    link.id = `${listId}-${options.length}`;
    link.tabIndex = -1;
    link.setAttribute('role', 'option');
    link.setAttribute('aria-selected', 'false');
    options.push(link);
    return link;
  }

  function group(label: string, heading: string) {
    const node = element('div', '');
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', label);
    const title = element('div', 'px-3 pb-1 pt-2 text-sm text-on-surface-variant', heading);
    title.setAttribute('aria-hidden', 'true');
    node.append(title);
    list.append(node);
    return node;
  }

  function render(answer: Answer) {
    list.replaceChildren();
    options = [];
    active = -1;
    input.removeAttribute('aria-activedescendant');
    status.textContent = answer.status;
    const labels = answer.labels;
    if (!labels) return close();
    list.setAttribute('aria-label', labels.list);
    if (answer.products.length > 0) {
      const products = group(labels.products, labels.products);
      for (const product of answer.products) {
        const link = option(product.href);
        if (product.image) {
          const photo = element('img', 'size-10 shrink-0 rounded-md bg-surface-container-low object-contain');
          Object.assign(photo, { src: product.image, alt: '', width: 40, height: 40, loading: 'lazy', decoding: 'async' });
          link.append(photo);
        } else link.append(element('span', 'size-10 shrink-0 rounded-md bg-surface-container-low'));
        const text = element('span', 'min-w-0 flex-1');
        text.append(element('span', 'line-clamp-2 font-semibold wrap-anywhere', product.name), element('span', 'block text-sm text-on-surface-variant', product.size));
        link.append(text, element('span', 'shrink-0 font-semibold', product.price));
        products.append(link);
      }
    }
    if (answer.categories.length > 0) {
      const categories = group(labels.categories, labels.categories);
      for (const category of answer.categories) {
        const link = option(category.href);
        link.append(element('span', 'font-semibold text-primary wrap-anywhere', category.name));
        categories.append(link);
      }
    }
    if (options.length === 0) close();
    else open();
  }

  async function load(query: string) {
    const known = cache.get(query);
    if (known) return render(known);
    request?.abort();
    request = new AbortController();
    try {
      const params = new URLSearchParams({ locale, q: query });
      const response = await fetch(`/api/search/suggest?${params}`, { signal: request.signal });
      if (!response.ok) return close(); // busy or offline: the form still searches
      const answer = (await response.json()) as Answer;
      cache.set(query, answer);
      if (input.value.trim() === query) render(answer);
    } catch {
      // Aborted by newer typing, or offline.
    }
  }

  function go(href: string) {
    close();
    navigate(href);
  }

  function onInput() {
    clearTimeout(timer);
    const query = input.value.trim();
    if (Array.from(query).length < MIN_LETTERS) {
      request?.abort();
      return close();
    }
    timer = setTimeout(() => void load(query), DEBOUNCE_MS);
  }
  input.addEventListener('input', onInput);
  // Letters typed while this file was still loading (slow network).
  if (document.activeElement === input && input.value !== input.defaultValue) onInput();

  input.addEventListener('keydown', (event) => {
    const count = options.length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (count === 0) return;
      event.preventDefault();
      if (list.hidden) open();
      if (event.key === 'ArrowDown') setActive((active + 1) % count);
      else setActive(active <= 0 ? count - 1 : active - 1);
    } else if (event.key === 'Enter' && !list.hidden && active >= 0) {
      event.preventDefault();
      go(options[active]!.href);
    } else if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault(); // keep what was typed; a second Escape clears it
      close();
    }
  });

  input.addEventListener('blur', close);
  // Keep the focus in the field while a suggestion is pressed (mouse and touch).
  list.addEventListener('mousedown', (event) => event.preventDefault());
  list.addEventListener('click', (event) => {
    const link = (event.target as Element).closest('a');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(link.href);
  });
}
