function tokenizeQuery(query) {
  if (typeof query !== "string") return [];
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

function getSectionText(section) {
  const keywords = section?.dataset?.keywords ?? section?.getAttribute?.("data-keywords") ?? "";
  const body = section?.textContent ?? "";
  return `${keywords} ${body}`.toLowerCase();
}

/**
 * Minimal section element shape consumed by docs search filtering.
 * @typedef {Object} DocSectionElement
 * @property {string} [id] - Section DOM id matched against table-of-contents anchors.
 * @property {boolean} [hidden] - Visibility flag updated by {@link DocsSearchController.applyFilter}.
 * @property {string | null} [textContent] - Rendered section text searched against query terms.
 * @property {{ keywords?: string }} [dataset] - Optional dataset carrying `keywords`.
 * @property {(name: string) => string | null} [getAttribute] - Optional attribute reader fallback for `data-keywords`.
 */

/**
 * Configuration options for {@link createDocsSearchController}.
 * @typedef {Object} DocsSearchControllerOptions
 * @property {any} [input] - Search `<input>` element.
 * @property {any} [clearBtn] - Button shown when the query is non-empty to clear search.
 * @property {any} [resetBtn] - Empty-state reset button wired to clear search.
 * @property {any} [statusEl] - Live-status element displaying match counts.
 * @property {any} [emptyEl] - Empty-state element shown when zero sections match.
 * @property {Iterable<DocSectionElement>} [sections] - Documentation section elements to filter.
 * @property {Iterable<any>} [tocLinks] - Table-of-contents anchor links synced with visible sections.
 */

/**
 * Controller API returned by {@link createDocsSearchController}.
 * @typedef {Object} DocsSearchController
 * @property {(rawQuery: unknown) => DocSectionElement[]} applyFilter - Filters sections and TOC links for a query.
 * @property {() => void} clearSearch - Clears the input, resets filtering, and returns focus to the input.
 * @property {() => void} destroy - Detaches all registered event listeners.
 */

/**
 * Checks whether all whitespace-separated terms in `query` appear in `text`
 * (case-insensitive).
 *
 * @param {unknown} text
 * @param {unknown} query
 * @returns {boolean}
 */
export function matchesDocQuery(text, query) {
  const terms = tokenizeQuery(query);
  if (terms.length === 0) return true;
  const haystack = typeof text === "string" ? text.toLowerCase() : "";
  return terms.every((term) => haystack.includes(term));
}

/**
 * Returns the subset of `sections` whose `data-keywords` and text content
 * contain every term in `query`.
 *
 * @param {Iterable<DocSectionElement> | null | undefined} sections
 * @param {unknown} query
 * @returns {DocSectionElement[]}
 */
export function filterDocSections(sections, query) {
  const list = Array.from(sections || []);
  const terms = tokenizeQuery(query);
  if (terms.length === 0) return list;
  return list.filter((section) => {
    const haystack = getSectionText(section);
    return terms.every((term) => haystack.includes(term));
  });
}

/**
 * Wires live documentation search filtering across section elements, TOC links,
 * clear/reset controls, and status announcements.
 *
 * @param {DocsSearchControllerOptions} [options={}]
 * @returns {DocsSearchController}
 */
export function createDocsSearchController(options = {}) {
  const input = options.input ?? null;
  const clearBtn = options.clearBtn ?? null;
  const resetBtn = options.resetBtn ?? null;
  const statusEl = options.statusEl ?? null;
  const emptyEl = options.emptyEl ?? null;
  const sections = Array.from(options.sections ?? []);
  const tocLinks = Array.from(options.tocLinks ?? []);

  function applyFilter(rawQuery) {
    const query = typeof rawQuery === "string" ? rawQuery : "";
    const trimmed = query.trim();
    const matched = filterDocSections(sections, query);
    const matchedIds = new Set(matched.map((sec) => sec.id));

    for (const sec of sections) {
      sec.hidden = !matchedIds.has(sec.id);
    }

    for (const link of tocLinks) {
      const href = link.getAttribute?.("href") || "";
      const targetId = href.startsWith("#") ? href.slice(1) : "";
      const isVisible = !targetId || matchedIds.has(targetId);
      link.hidden = !isVisible;
      if (link.parentElement?.tagName === "LI") {
        link.parentElement.hidden = !isVisible;
      }
    }

    if (clearBtn) {
      clearBtn.hidden = trimmed.length === 0;
    }

    if (emptyEl) {
      emptyEl.hidden = matched.length > 0;
    }

    if (statusEl) {
      if (trimmed.length === 0) {
        statusEl.textContent = `Showing all ${sections.length} sections`;
      } else if (matched.length === 0) {
        statusEl.textContent = `No sections match "${trimmed}"`;
      } else {
        statusEl.textContent = `Showing ${matched.length} of ${sections.length} sections`;
      }
    }

    return matched;
  }

  function clearSearch() {
    if (input) {
      input.value = "";
    }
    applyFilter("");
    input?.focus?.();
  }

  function handleInput() {
    applyFilter(input?.value ?? "");
  }

  function handleKeydown(event) {
    if (event?.key === "Escape" && (input?.value ?? "").length > 0) {
      event.preventDefault?.();
      clearSearch();
    }
  }

  input?.addEventListener?.("input", handleInput);
  input?.addEventListener?.("keydown", handleKeydown);
  clearBtn?.addEventListener?.("click", clearSearch);
  resetBtn?.addEventListener?.("click", clearSearch);

  applyFilter(input?.value ?? "");

  return {
    applyFilter,
    clearSearch,
    destroy() {
      input?.removeEventListener?.("input", handleInput);
      input?.removeEventListener?.("keydown", handleKeydown);
      clearBtn?.removeEventListener?.("click", clearSearch);
      resetBtn?.removeEventListener?.("click", clearSearch);
    },
  };
}
