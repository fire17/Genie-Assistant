// A rule names host-owned UI states. It cannot query values, run handlers,
// create selectors or subscribe to message data. The browser re-evaluates
// selectors locally and removing the parent sheet removes every rule.
function visualPredicate(states) {
  const invalid = reason => { throw new Error(reason) }
  let budget = 48
  function predicate(expr, depth = 0) {
    if (--budget < 0 || depth > 5) invalid('behavior-budget')
    if (typeof expr === 'string') {
      if (!Object.hasOwn(states,expr)) invalid('behavior-state')
      return states[expr]
    }
    if (!Array.isArray(expr)) invalid('behavior-test')
    const [op,...terms] = expr
    if (op === 'not' && terms.length === 1) return ':not('+predicate(terms[0],depth+1)+')'
    if ((op !== 'all' && op !== 'any') || terms.length < 2 || terms.length > 6)
      invalid('behavior-test')
    const tests = terms.map(term=>predicate(term,depth+1))
    return op === 'all' ? tests.join('') : ':is('+tests.join(',')+')'
  }
  return predicate
}

function compileVisualBehavior({scope, states, rules, render}) {
  const invalid = reason => { throw new Error(reason) }
  if (!states || !Array.isArray(rules) || rules.length > 4) invalid('behavior-rules')
  const predicate = visualPredicate(states)
  return rules.map((rule,index)=>{
    if (!rule || Object.getPrototypeOf(rule)!==Object.prototype ||
        Object.keys(rule).length !== 2 || !Object.hasOwn(rule,'if') || !Object.hasOwn(rule,'set') ||
        !rule.set || Object.getPrototypeOf(rule.set)!==Object.prototype ||
        Object.hasOwn(rule.set,'when') || Object.hasOwn(rule.set,'order')) invalid('behavior-rule')
    // Equal specificity keeps declaration order meaningful. Never move a
    // control to another slot in response to focus or a press.
    const condition = predicate(rule.if)
    return render(scope+':where('+condition+')',rule.set,index)
  }).join('\n')
}
