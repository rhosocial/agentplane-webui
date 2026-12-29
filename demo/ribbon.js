// demo/ribbon.js
//
// Ribbon behaviour only: tab switching with the keyboard model the tablist
// pattern asks for, pressed-state toggles that are exclusive inside a group
// that declares one, and gallery tiles that behave like a single-choice list.
// Everything the ribbon shows is already in the markup; this module never
// invents a command.

class RibbonTabs {
  constructor(strip) {
    this.strip = strip;
    this.tabs = Array.from(strip.querySelectorAll('[role="tab"]'));
    this.panels = Array.from(
      strip.closest('.ribbon').querySelectorAll('[role="tabpanel"]')
    );
  }

  start() {
    this.tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => this.select(index));
      tab.addEventListener('keydown', (event) => this.onKeydown(event, index));
    });
  }

  select(index) {
    const target = this.tabs[index];
    if (!target) return;
    this.tabs.forEach((tab, position) => {
      tab.setAttribute('aria-selected', String(position === index));
      tab.tabIndex = position === index ? 0 : -1;
    });
    const controlled = target.getAttribute('aria-controls');
    this.panels.forEach((panel) => {
      panel.hidden = panel.id !== controlled;
    });
  }

  onKeydown(event, index) {
    const last = this.tabs.length - 1;
    const moves = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    };
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    this.select(move);
    this.tabs[move].focus();
  }
}

class RibbonToggles {
  constructor(ribbon) {
    this.ribbon = ribbon;
  }

  start() {
    this.ribbon.addEventListener('click', (event) => {
      const tile = event.target.closest('.ribbon-gallery__tile');
      if (tile) {
        this.#chooseOne(tile.parentElement, tile);
        return;
      }
      const button = event.target.closest('.ribbon-btn');
      if (!button || button.disabled) return;
      const channel = button.dataset.radio;
      if (channel) {
        this.#chooseOne(
          button.closest('[role="tabpanel"]'),
          button,
          `[data-radio="${channel}"]`
        );
        return;
      }
      if (!button.hasAttribute('aria-pressed')) return;
      button.setAttribute(
        'aria-pressed',
        button.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'
      );
    });
  }

  #chooseOne(scope, selected, selector = '.ribbon-gallery__tile') {
    if (!scope) return;
    const members = selector.startsWith('[data-radio')
      ? Array.from(scope.querySelectorAll(selector))
      : Array.from(scope.querySelectorAll(selector));
    members.forEach((member) => {
      member.setAttribute('aria-pressed', String(member === selected));
    });
  }
}

class Ribbon {
  static enhanceAll() {
    document.querySelectorAll('[data-ribbon]').forEach((ribbon) => {
      const strip = ribbon.querySelector('[role="tablist"]');
      if (strip) new RibbonTabs(strip).start();
      new RibbonToggles(ribbon).start();
    });
  }
}

Ribbon.enhanceAll();
