import { describe, expect, it } from "vitest";
import { demoDocument } from "@/lib/web/demo-content";
import { webDocumentSchema, type Section, type SectionType, type WebDocument } from "@/lib/web/document";
import { createHistory, historyReducer, type EditorSnapshot, type History } from "@/lib/web/editor/history";
import {
  addableSections,
  addSection,
  duplicateSection,
  moveSection,
  pruneBrokenAnchors,
  removeSection,
  sectionActions,
  toggleSectionHidden,
} from "@/lib/web/editor/sections";
import { switchTemplate } from "@/lib/web/editor/template-switch";
import { checkSections, TEMPLATE_KEYS, type TemplateKey } from "@/lib/web/templates";

function snapshot(title: string): EditorSnapshot {
  const document = demoDocument("services", "Acme");
  return { document: { ...document, meta: { ...document.meta, seoTitle: title } }, palette: "corporate_blue" };
}

function titleOf(state: History): string {
  return state.present.document.meta.seoTitle;
}

function byType(doc: WebDocument, type: SectionType): Section {
  const section = doc.sections.find((s) => s.type === type);
  if (!section) throw new Error(`missing ${type}`);
  return section;
}

function types(doc: WebDocument): SectionType[] {
  return doc.sections.map((s) => s.type);
}

function expectValid(template: TemplateKey, doc: WebDocument) {
  const parsed = webDocumentSchema.safeParse(doc);
  expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  expect(checkSections(template, doc)).toEqual([]);
}

describe("editor history", () => {
  it("records changes and walks undo/redo", () => {
    const a = snapshot("a");
    let state = createHistory(a);
    expect(state).toEqual({ past: [], present: a, future: [] });
    state = historyReducer(state, { type: "change", snapshot: snapshot("b") });
    state = historyReducer(state, { type: "change", snapshot: snapshot("c") });
    expect(titleOf(state)).toBe("c");
    expect(state.past.map((s) => s.document.meta.seoTitle)).toEqual(["a", "b"]);

    state = historyReducer(state, { type: "undo" });
    expect(titleOf(state)).toBe("b");
    state = historyReducer(state, { type: "undo" });
    expect(titleOf(state)).toBe("a");
    expect(state.future.map((s) => s.document.meta.seoTitle)).toEqual(["b", "c"]);

    const atStart = historyReducer(state, { type: "undo" });
    expect(atStart).toBe(state);

    state = historyReducer(state, { type: "redo" });
    state = historyReducer(state, { type: "redo" });
    expect(titleOf(state)).toBe("c");
    expect(historyReducer(state, { type: "redo" })).toBe(state);
  });

  it("clears redo when a change follows an undo", () => {
    let state = createHistory(snapshot("a"));
    state = historyReducer(state, { type: "change", snapshot: snapshot("b") });
    state = historyReducer(state, { type: "undo" });
    expect(state.future).toHaveLength(1);
    state = historyReducer(state, { type: "change", snapshot: snapshot("x") });
    expect(state.future).toEqual([]);
    expect(titleOf(state)).toBe("x");
    expect(state.past.map((s) => s.document.meta.seoTitle)).toEqual(["a"]);
  });

  it("caps the past at 50 entries, dropping the oldest", () => {
    let state = createHistory(snapshot("0"));
    for (let i = 1; i <= 60; i++) state = historyReducer(state, { type: "change", snapshot: snapshot(String(i)) });
    expect(state.past).toHaveLength(50);
    expect(state.past[0]?.document.meta.seoTitle).toBe("10");
    expect(state.past[49]?.document.meta.seoTitle).toBe("59");
    expect(titleOf(state)).toBe("60");
  });

  it("reset clears past and future", () => {
    let state = createHistory(snapshot("a"));
    state = historyReducer(state, { type: "change", snapshot: snapshot("b") });
    state = historyReducer(state, { type: "change", snapshot: snapshot("c") });
    state = historyReducer(state, { type: "undo" });
    const r = snapshot("r");
    state = historyReducer(state, { type: "reset", snapshot: r });
    expect(state).toEqual({ past: [], present: r, future: [] });
  });

  it("never mutates the previous state", () => {
    const initial = createHistory(snapshot("a"));
    const frozen = structuredClone(initial);
    const next = historyReducer(initial, { type: "change", snapshot: snapshot("b") });
    historyReducer(next, { type: "undo" });
    expect(initial).toEqual(frozen);
  });
});

describe("section actions", () => {
  const doc = demoDocument("services", "Acme");
  const id = (type: SectionType) => byType(doc, type).id;

  it("locks header, hero and footer", () => {
    const locked = { canMoveUp: false, canMoveDown: false, canDuplicate: false, canHide: false, canRemove: false };
    expect(sectionActions("services", doc, id("header"))).toEqual(locked);
    expect(sectionActions("services", doc, id("hero"))).toEqual(locked);
    expect(sectionActions("services", doc, id("footer"))).toEqual(locked);
  });

  it("lets a list section move, duplicate, hide and be removed, but never past the hero", () => {
    // cards sits right after the hero.
    expect(sectionActions("services", doc, id("cards"))).toEqual({
      canMoveUp: false,
      canMoveDown: true,
      canDuplicate: true,
      canHide: true,
      canRemove: true,
    });
    expect(sectionActions("services", doc, id("faq"))).toEqual({
      canMoveUp: true,
      canMoveDown: true,
      canDuplicate: true,
      canHide: true,
      canRemove: true,
    });
  });

  it("lets a single optional section move but not duplicate, and never past the footer", () => {
    // form sits right before the footer.
    expect(sectionActions("services", doc, id("form"))).toEqual({
      canMoveUp: true,
      canMoveDown: false,
      canDuplicate: false,
      canHide: true,
      canRemove: true,
    });
    expect(sectionActions("services", doc, id("stats"))).toMatchObject({ canDuplicate: false, canMoveUp: true });
  });

  it("throws for an unknown section", () => {
    expect(() => sectionActions("services", doc, crypto.randomUUID())).toThrow();
  });
});

describe("section operations", () => {
  it("moves a section and never crosses the fixed ones", () => {
    const doc = demoDocument("services", "Acme");
    const before = structuredClone(doc);
    const steps = byType(doc, "steps").id;
    const moved = moveSection(doc, steps, -1);
    expect(types(moved).slice(0, 4)).toEqual(["header", "hero", "steps", "cards"]);
    expect(doc).toEqual(before);
    expectValid("services", moved);

    expect(() => moveSection(moved, steps, -1)).toThrow();
    expect(() => moveSection(doc, byType(doc, "form").id, 1)).toThrow();
    expect(() => moveSection(doc, byType(doc, "hero").id, 1)).toThrow();
    expect(() => moveSection(doc, byType(doc, "footer").id, -1)).toThrow();

    const down = moveSection(doc, byType(doc, "faq").id, 1);
    expect(types(down).slice(-3)).toEqual(["form", "faq", "footer"]);
  });

  it("duplicates a list section with a fresh id right after the original", () => {
    const doc = demoDocument("services", "Acme");
    const before = structuredClone(doc);
    const faq = byType(doc, "faq");
    const result = duplicateSection(doc, faq.id);
    const index = result.sections.findIndex((s) => s.id === faq.id);
    const copy = result.sections[index + 1];
    if (!copy) throw new Error("missing copy");
    expect(copy.type).toBe("faq");
    expect(copy.id).not.toBe(faq.id);
    expect(copy.id).toMatch(/^[0-9a-f-]{36}$/);
    expect({ ...copy, id: faq.id }).toEqual(faq);
    expect(result.sections).toHaveLength(doc.sections.length + 1);
    expect(doc).toEqual(before);
    expectValid("services", result);
    // The copy does not share nested objects with the original.
    if (copy.type === "faq" && copy.items[0]) copy.items[0].question = "changed";
    expect(faq.type === "faq" && faq.items[0]?.question).not.toBe("changed");
  });

  it("refuses to duplicate single sections", () => {
    const doc = demoDocument("services", "Acme");
    expect(() => duplicateSection(doc, byType(doc, "form").id)).toThrow();
    expect(() => duplicateSection(doc, byType(doc, "hero").id)).toThrow();
  });

  it("toggles hidden on optional sections only", () => {
    const doc = demoDocument("services", "Acme");
    const before = structuredClone(doc);
    const stats = byType(doc, "stats").id;
    const hidden = toggleSectionHidden(doc, stats);
    expect(hidden.sections.find((s) => s.id === stats)?.hidden).toBe(true);
    expect(toggleSectionHidden(hidden, stats).sections.find((s) => s.id === stats)?.hidden).toBe(false);
    expect(doc).toEqual(before);
    expect(() => toggleSectionHidden(doc, byType(doc, "header").id)).toThrow();
  });

  it("removes optional sections and refuses required ones", () => {
    const doc = demoDocument("services", "Acme");
    const before = structuredClone(doc);
    const stats = byType(doc, "stats").id;
    const result = removeSection(doc, stats);
    expect(result.sections.some((s) => s.id === stats)).toBe(false);
    expect(result.sections).toHaveLength(doc.sections.length - 1);
    expect(doc).toEqual(before);
    for (const type of ["header", "hero", "footer"] as const) {
      expect(() => removeSection(doc, byType(doc, type).id)).toThrow();
    }
  });
});

describe("links after section operations", () => {
  const hrefs = (doc: WebDocument) => {
    const header = byType(doc, "header");
    return header.type === "header" ? [...header.links.map((l) => l.href), header.cta?.href] : [];
  };

  it("drops links to a section that is hidden, and undo brings them back", () => {
    const doc = demoDocument("services", "Acme");
    expect(hrefs(doc)).toContain("#faq");
    const hidden = toggleSectionHidden(doc, byType(doc, "faq").id);
    expect(hrefs(hidden)).not.toContain("#faq");
    expectValid("services", hidden);

    let state = createHistory({ document: doc, palette: "corporate_blue" });
    state = historyReducer(state, { type: "change", snapshot: { document: hidden, palette: "corporate_blue" } });
    state = historyReducer(state, { type: "undo" });
    expect(hrefs(state.present.document)).toContain("#faq");
    expectValid("services", state.present.document);
  });

  it("drops links to a removed section and to anchors renumbered by the removal", () => {
    const doc = demoDocument("services", "Acme");
    const removed = removeSection(doc, byType(doc, "form").id);
    expect(hrefs(removed)).not.toContain("#form");
    expectValid("services", removed);

    const doubled = duplicateSection(doc, byType(doc, "cards").id);
    const header = byType(doubled, "header");
    const linked = {
      ...doubled,
      sections: doubled.sections.map((s) =>
        s.type === "header" && header.type === "header" ? { ...header, links: [...header.links, { label: "Más", href: "#cards-2" }] } : s,
      ),
    };
    expectValid("services", linked);
    const firstCards = removeSection(linked, byType(linked, "cards").id);
    expect(hrefs(firstCards)).not.toContain("#cards-2");
    expectValid("services", firstCards);
  });

  it("keeps a moved document valid", () => {
    const doc = demoDocument("services", "Acme");
    const moved = moveSection(doc, byType(doc, "faq").id, -1);
    expect(hrefs(moved)).toEqual(hrefs(doc));
    expectValid("services", moved);
  });
});

describe("adding sections", () => {
  it("lists duplicable types and missing single types the template allows", () => {
    const doc = demoDocument("services", "Acme");
    expect(addableSections("services", doc)).toEqual(["cards", "testimonials", "faq"]);

    const withoutForm = removeSection(doc, byType(doc, "form").id);
    const withoutStats = removeSection(withoutForm, byType(doc, "stats").id);
    expect(addableSections("services", withoutStats)).toEqual(["cards", "stats", "testimonials", "faq", "form"]);
    // gallery is duplicable but services does not allow it.
    expect(addableSections("services", withoutStats)).not.toContain("gallery");
  });

  it("inserts demo content before the footer and stays valid", () => {
    const doc = demoDocument("services", "Acme");
    const removed = removeSection(doc, byType(doc, "stats").id);
    const before = structuredClone(removed);
    const result = addSection("services", removed, "stats");
    expect(types(result).slice(-2)).toEqual(["stats", "footer"]);
    const stats = byType(result, "stats");
    expect(stats.hidden).toBe(false);
    expect(stats.type === "stats" && stats.items.length).toBeGreaterThan(0);
    expect(removed).toEqual(before);
    expectValid("services", result);

    const extraCards = addSection("services", doc, "cards");
    expect(types(extraCards).filter((t) => t === "cards")).toHaveLength(2);
    expectValid("services", extraCards);
  });

  it("drops demo links whose anchor does not exist in the document", () => {
    // product's value CTA points to #steps; plans CTAs point to #cta.
    // Removing sections prunes the links to them; adding must not add new issues.
    const doc = demoDocument("product", "Acme");
    const noValue = removeSection(removeSection(doc, byType(doc, "steps").id), byType(doc, "value").id);
    const withValue = addSection("product", noValue, "value");
    expect(byType(withValue, "value")).toMatchObject({ cta: null });
    expect(checkSections("product", noValue)).toEqual(expect.arrayContaining(checkSections("product", withValue)));

    const noCta = removeSection(removeSection(doc, byType(doc, "plans").id), byType(doc, "cta").id);
    const withPlans = addSection("product", noCta, "plans");
    const plans = byType(withPlans, "plans");
    expect(plans.type === "plans" && plans.items.every((item) => item.cta === null)).toBe(true);
    expect(checkSections("product", noCta)).toEqual(expect.arrayContaining(checkSections("product", withPlans)));
  });

  it("points a mandatory link to the hero instead of dropping it", () => {
    const doc = demoDocument("product", "Acme");
    const cta = byType(doc, "cta");
    const broken = { ...cta, cta: { label: "Ver planes", href: "#plans" } } as Section;
    const withoutPlans = doc.sections.filter((s) => s.type !== "plans");
    expect(pruneBrokenAnchors(broken, withoutPlans)).toEqual({
      section: { ...broken, cta: { label: "Ver planes", href: "#hero" } },
      pruned: 1,
    });
    expect(pruneBrokenAnchors(broken, doc.sections)).toEqual({ section: broken, pruned: 0 });
  });

  it("throws on types that cannot be added", () => {
    const doc = demoDocument("services", "Acme");
    expect(() => addSection("services", doc, "form")).toThrow();
    expect(() => addSection("services", doc, "gallery")).toThrow();
    expect(() => addSection("services", doc, "header")).toThrow();
  });
});

describe("template switch", () => {
  it("services -> product keeps shared content and lists lost types", () => {
    const source = demoDocument("services", "Acme");
    const edited: WebDocument = {
      ...source,
      meta: { ...source.meta, seoTitle: "SEO propio", privacyUrl: "https://acme.test/privacidad" },
      sections: source.sections.map((s) => {
        if (s.type === "hero" || s.type === "faq" || s.type === "testimonials" || s.type === "cards") {
          return { ...s, title: `Mi ${s.type}` };
        }
        return s;
      }),
    };
    const before = structuredClone(edited);
    const { document, lost } = switchTemplate(edited, "services", "product", "Acme");

    for (const type of ["hero", "faq", "cards"] as const) {
      expect(byType(document, type)).toMatchObject({ title: `Mi ${type}` });
    }
    // product has no testimonials section, so it is lost with stats and form.
    expect(lost).toEqual(["stats", "testimonials", "form"]);
    expect(types(document)).not.toContain("testimonials");
    expect(document.meta).toEqual(edited.meta);
    expect(types(document)).toEqual(types(demoDocument("product", "Acme")));
    expect(edited).toEqual(before);
    expectValid("product", document);
  });

  it("services -> campaign keeps testimonials and form", () => {
    const source = demoDocument("services", "Acme");
    const testimonials = byType(source, "testimonials");
    const form = byType(source, "form");
    const { document, lost } = switchTemplate(source, "services", "campaign", "Acme");
    expect(byType(document, "testimonials")).toEqual(testimonials);
    expect(byType(document, "form")).toEqual(form);
    expect(lost).toEqual(["steps", "stats"]);
    expectValid("campaign", document);
  });

  it("product -> campaign keeps value and gallery", () => {
    const source = demoDocument("product", "Acme");
    const value = byType(source, "value");
    const gallery = byType(source, "gallery");
    const { document, lost } = switchTemplate(source, "product", "campaign", "Acme");
    expect(byType(document, "gallery")).toEqual(gallery);
    // value's CTA pointed to #steps, which campaign does not have.
    expect(byType(document, "value")).toEqual({ ...value, cta: null });
    expect(lost).toEqual(["steps", "plans", "cta"]);
    expectValid("campaign", document);
  });

  it("carries every duplicated section and hidden ones", () => {
    const source = demoDocument("services", "Acme");
    const doubled = duplicateSection(source, byType(source, "faq").id);
    const hidden = toggleSectionHidden(doubled, byType(source, "testimonials").id);
    const withHiddenStats = toggleSectionHidden(hidden, byType(source, "stats").id);
    const { document, lost } = switchTemplate(withHiddenStats, "services", "campaign", "Acme");
    expect(types(document).filter((t) => t === "faq")).toHaveLength(2);
    expect(byType(document, "testimonials").hidden).toBe(true);
    expect(lost).toEqual(["steps", "stats"]);
    expectValid("campaign", document);
  });

  it("drops header and footer nav links to sections the target lacks", () => {
    const source = demoDocument("services", "Acme");
    const { document } = switchTemplate(source, "services", "product", "Acme");
    const header = byType(document, "header");
    // services header links: #cards, #steps, #faq; cta #form (product has no form).
    expect(header.type === "header" && header.links.map((l) => l.href)).toEqual(["#cards", "#steps", "#faq"]);
    expect(header.type === "header" && header.cta).toBeNull();
    const hero = byType(document, "hero");
    expect(hero.type === "hero" && hero.primaryCta).toBeNull();
    expect(hero.type === "hero" && hero.secondaryCta?.href).toBe("#cards");
  });

  it("counts the links it drops or retargets", () => {
    const source = demoDocument("services", "Acme");
    expect(switchTemplate(source, "services", "services", "Acme").prunedLinks).toBe(0);
    // services header CTA and hero primary CTA point to #form, which product lacks.
    expect(switchTemplate(source, "services", "product", "Acme").prunedLinks).toBe(2);
  });

  it("every pair of templates produces a valid document", () => {
    for (const from of TEMPLATE_KEYS) {
      for (const to of TEMPLATE_KEYS) {
        const { document } = switchTemplate(demoDocument(from, "Acme"), from, to, "Acme");
        expectValid(to, document);
      }
    }
  });
});
