document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button) return;
  if(button.hasAttribute('data-back')) history.back();
  if(button.hasAttribute('data-add')) {
    const items=button.previousElementSibling;
    const clone=items.firstElementChild.cloneNode(true);
    for(const input of clone.querySelectorAll('input')) input.value=input.defaultValue;
    items.append(clone);
    clone.querySelector('select, input').focus();
  }
  if(button.hasAttribute('data-remove')) {
    const line=button.closest('.line');
    if(line.parentElement.children.length>1) line.remove();
  }
});
document.addEventListener('input',event=>{
  if(!event.target.hasAttribute('data-search')) return;
  const query=event.target.value.trim().toLowerCase();
  for(const row of event.target.closest('section').querySelectorAll('tbody tr')) {
    row.hidden=!row.textContent.toLowerCase().includes(query);
  }
});
function updateFulfillment() {
  const mode=document.querySelector('select[name="fulfillment"]');
  if(!mode) return;
  for(const group of mode.form.querySelectorAll('[data-fulfillment]')) {
    const inactive=group.dataset.fulfillment!==mode.value;
    group.hidden=inactive;
    group.disabled=inactive;
  }
}
document.querySelector('select[name="fulfillment"]')?.addEventListener('change',updateFulfillment);
window.addEventListener('pageshow',updateFulfillment);
updateFulfillment();
document.querySelector('form[data-auto-submit]')?.addEventListener('change',event=>{
  event.currentTarget.requestSubmit();
});
