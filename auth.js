window.lucide?.createIcons();

const passwordInput = document.querySelector('#password');
const toggleButton = document.querySelector('.password-toggle');

toggleButton?.addEventListener('click', () => {
  passwordInput.type = passwordInput.type === 'password' ? 'text' : 'password';
  toggleButton.innerHTML = passwordInput.type === 'password'
    ? '<i data-lucide="eye"></i>'
    : '<i data-lucide="eye-off"></i>';
  window.lucide?.createIcons();
});

document.querySelector('.auth-form')?.addEventListener('submit', (event) => {
  const password = document.querySelector('[name="password"]');
  const confirmation = document.querySelector('[name="confirm_password"]');
  if (confirmation && password.value !== confirmation.value) {
    event.preventDefault();
    confirmation.setCustomValidity('Please make sure both passwords match.');
    confirmation.reportValidity();
  } else {
    confirmation?.setCustomValidity('');
  }
});
