// Wording for a Mac. The app and the stream page say "PC"; when the computer is a Mac, this changes
// the words shown ("this PC" -> "this Mac", "the tray" -> "the menu bar"). Names people chose stay as
// they are: only "this PC", "your PC" and the like are changed, never a "PC" on its own in a name.
// The stream page gets this file only when the computer being streamed is a Mac (server.js).
(function () {
  'use strict';
  const RULES = [
    // Somebody else's computer, or any computer: that one may well be a PC, so just "computer".
    [/\b(their(?: own| Windows)?|a|an|one|another|any|each|every|other|new|own|same|wrong|unknown|else's|else’s) PC\b/gi, '$1 computer'],
    [/\b(this|the|your|that) PC\b/gi, '$1 Mac'],
    [/\bPCs\b/g, 'computers'],
    [/(^\s*|[.!?] )PC (names?)\b/g, '$1Computer $2'],
    [/\bPC (names?)\b/g, 'computer $1'],
    [/^(\s*)PC(\s*)$/, '$1Computer$2'],
    [/^(\s*)PC (encoder|default|keeps running)\b/, '$1Mac $2'],
    [/\(PC\)/g, '(Mac)'],
    [/\btheir Windows computer\b/g, 'their computer'],
    [/\bthe tray (?:menu|icon)\b/g, 'the menu bar'],
    [/\bthe tray\b/g, 'the menu bar'],
  ];
  function text(s) {
    if (typeof s !== 'string' || !/PC|tray/.test(s)) return s;
    return RULES.reduce((t, [from, to]) => t.replace(from, to), s);
  }

  const ATTRS = ['title', 'placeholder', 'aria-label'];
  const skip = el => !el || /^(SCRIPT|STYLE|TEXTAREA|CODE)$/.test(el.nodeName);
  function fixAttrs(el) {
    for (const a of ATTRS) {
      const now = el.getAttribute(a);
      if (now && text(now) !== now) el.setAttribute(a, text(now));
    }
  }
  function fix(node) {
    if (node.nodeType === 3) {
      if (!skip(node.parentElement) && text(node.data) !== node.data) node.data = text(node.data);
      return;
    }
    if (node.nodeType !== 1 || skip(node)) return;
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) fix(walk.currentNode);
    fixAttrs(node);
    node.querySelectorAll(ATTRS.map(a => `[${a}]`).join(',')).forEach(fixAttrs);
  }

  // Changes what's on the page now, then everything added later, before it is ever drawn.
  function watch() {
    fix(document.documentElement);
    new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(fix);
        else if (m.type === 'attributes') fixAttrs(m.target);
        else fix(m.target);
      }
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    const ask = window.confirm;
    window.confirm = s => ask.call(window, text(String(s)));
  }

  if (typeof module === 'object' && module.exports) module.exports = { text };
  else window.BeamMac = { text, watch };
})();
