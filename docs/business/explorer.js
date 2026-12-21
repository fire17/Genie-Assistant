'use strict';

// Only display the generated decisions. The browser never evaluates a policy.
(() => {
  const el = id => document.getElementById(id);
  const cases = window.genieCases;
  const policies = ['On-premises only', 'Approved providers'];
  const members = ['Analyst', 'Guest', 'Network owner', 'Project admin'];
  const spaces = ['Design', 'Research', 'Partner network'];
  const actions = ['Read content', 'Use local model', 'Use cloud model', 'Export data', 'Run workflow', 'Manage members'];
  const icons = ['read', 'local', 'cloud', 'export', 'flow', 'group'];
  const form = el('request');
  const controls = form.elements;

  // Reject partial, conflicting or stale fixtures before showing any result.
  const find = (policy, member, space, action) => cases.find(c => c?.policy === policy &&
    c.member === member && c.space === space && c.action === action);
  const valid = Array.isArray(cases) &&
    cases.length === policies.length * members.length * spaces.length * actions.length &&
    policies.every(p => members.every(m => spaces.every(s => actions.every(a => {
      const row = find(p, m, s, a);
      return typeof row?.allowed === 'boolean' && typeof row.reason === 'string' && row.reason.trim();
    }))));
  if (!valid) {
    el('failure').hidden = false;
    return;
  }

  function radios(container, name, options, symbols) {
    options.forEach((option, i) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = name;
      input.value = option;
      const content = document.createElement('span');
      const icon = el('restart').querySelector('svg').cloneNode(true);
      icon.firstElementChild.setAttribute('href', '#' + symbols[i]);
      content.append(icon, option);
      label.append(input, content);
      el(container).append(label);
    });
  }
  radios('policies', 'policy', policies, ['server', 'providers']);
  radios('actions', 'action', actions, icons);
  for (const member of members) controls.member.add(new Option(member, member));
  for (const space of spaces) controls.space.add(new Option(space, space));

  const label = row => row.allowed ? 'Allowed' : 'Blocked';
  const result = document.querySelector('.result');
  function show() {
    const {policy, member, space, action} = Object.fromEntries(new FormData(form));
    const chosen = find(policy, member, space, action);
    const other = find(policies.find(p => p !== policy), member, space, action);
    result.dataset.allowed = chosen.allowed;
    el('personLabel').textContent = member;
    el('spaceLabel').textContent = space;
    el('actionLabel').textContent = action;
    el('actionIcon').setAttribute('href', '#' + icons[actions.indexOf(action)]);
    el('verdict').textContent = label(chosen);
    el('reason').textContent = chosen.reason;
    el('other').textContent = other.policy;
    el('alternative').dataset.allowed = other.allowed;
    el('alternative').textContent = label(other);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.querySelector('.shield').animate?.(
        [{ transform: 'scale(.9)', opacity: .65 }, { transform: 'scale(1)', opacity: 1 }],
        { duration: 230, easing: 'ease-out' }
      );
    }
  }

  function load(policy, member, space, action) {
    controls.policy.value = policy;
    controls.member.value = member;
    controls.space.value = space;
    controls.action.value = action;
    show();
  }
  const reset = () => load('On-premises only', 'Analyst', 'Design', 'Use cloud model');
  form.onchange = show;
  el('restart').onclick = reset;
  el('compare').onclick = () => {
    controls.policy.value = policies.find(p => p !== controls.policy.value);
    show();
  };
  const examples = {
    owner: ['Approved providers', 'Network owner', 'Design', 'Read content'],
    research: ['Approved providers', 'Analyst', 'Research', 'Use cloud model'],
    partner: ['Approved providers', 'Project admin', 'Partner network', 'Manage members']
  };
  for (const button of document.querySelectorAll('[data-example]')) {
    button.onclick = () => load(...examples[button.dataset.example]);
  }
  reset();
  el('demo').hidden = false;
  el('restart').hidden = false;
})();
