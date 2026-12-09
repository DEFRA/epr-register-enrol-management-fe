// RA-812 AC09: on the Make determination page of a type that asks for it
// (`data-clear-date-on-refusal`), choosing Refused clears any date already
// typed, so switching back to Approved shows the date boxes empty. CSS hides
// the date while Refused is chosen; with no JavaScript the date is only
// hidden, and a refusal ignores it server-side.

export function initDecisionForm(doc = document) {
  const forms = doc.querySelectorAll(
    'form[data-module="app-decision-form"][data-clear-date-on-refusal]'
  )
  for (const form of forms) {
    form.addEventListener('change', (event) => {
      const target = event.target
      if (
        target.name !== 'decision' ||
        target.value !== 'rejected' ||
        !target.checked
      ) {
        return
      }
      for (const input of form.querySelectorAll(
        '.app-decision-form__effective-date input'
      )) {
        input.value = ''
      }
    })
  }
}
