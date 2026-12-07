export function chooseAction({
  id,
  title,
  message,
  choices
}) {
  if (document.getElementById(id)) return Promise.resolve(null);
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.id = id;
    dialog.setAttribute('aria-labelledby', id + '-title');
    const heading = document.createElement('h2');
    heading.id = id + '-title';
    heading.textContent = title;
    const description = document.createElement('p');
    description.textContent = message;
    description.style.whiteSpace = 'pre-line';
    dialog.append(heading, description);
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    for (const {
      value,
      label,
      danger = false
    } of choices) {
      const button = document.createElement('button');
      button.textContent = label;
      button.dataset.choice = value || 'cancel';
      if (danger) button.className = 'danger';else if (value === choices[0].value && value !== null) button.className = 'primary';
      button.onclick = () => finish(value);
      dialog.append(button);
    }
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      finish(null);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}
