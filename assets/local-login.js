(() => {
  'use strict';

  const form = document.querySelector('#local-login');
  const modeButton = document.querySelector('#switch-mode');
  const resendButton = document.querySelector('#resend-confirmation');
  const email = document.querySelector('#account-email');
  const password = document.querySelector('#account-password');
  const repeat = document.querySelector('#account-repeat');
  const repeatRow = document.querySelector('#repeat-row');
  const migrationRow = document.querySelector('#migration-row');
  const legacyProfile = document.querySelector('#legacy-profile');
  const legacyPassword = document.querySelector('#legacy-password');
  const legacyPasswordRow = document.querySelector('#legacy-password-row');
  const previousPassword = document.querySelector('#previous-password');
  const previousPasswordRow = document.querySelector('#previous-password-row');
  const message = document.querySelector('#signin-status');
  const defaultMessage = 'Entre com seu e-mail e senha.';
  let create = false;
  let busy = false;

  for (const profile of LunaAuth.legacyProfiles()) {
    legacyProfile.add(new Option(profile.name, 'profile:' + profile.id));
  }
  migrationRow.hidden = legacyProfile.options.length < 2;

  function showLegacyPassword() {
    const selected = legacyProfile.value.startsWith('profile:');
    legacyPasswordRow.hidden = !selected;
    legacyPassword.required = selected;
    if (!selected) legacyPassword.value = '';
  }
  legacyProfile.addEventListener('change', showLegacyPassword);
  migrationRow.addEventListener('toggle', () => {
    if (!migrationRow.open) {
      legacyProfile.value = '';
      showLegacyPassword();
    }
  });

  function setMode(creating) {
    create = creating;
    resendButton.hidden = true;
    repeatRow.hidden = !create;
    repeat.required = create;
    repeat.value = '';
    previousPasswordRow.hidden = true;
    previousPassword.required = false;
    previousPassword.value = '';
    document.querySelector('#login-title').textContent = create ? 'Crie sua conta.' : 'Bom ter você aqui.';
    document.querySelector('#submit-label').textContent = create ? 'Criar minha conta' : 'Entrar no meu espaço';
    modeButton.textContent = create ? 'Já tenho uma conta' : 'Criar uma conta';
    password.autocomplete = create ? 'new-password' : 'current-password';
    password.minLength = create ? 10 : 1;
    message.textContent = create ? 'Use um e-mail que você possa confirmar.' : defaultMessage;
  }

  function setBusy(value) {
    busy = value;
    for (const field of form.elements) field.disabled = busy;
    modeButton.disabled = busy;
    resendButton.disabled = busy;
  }

  const callback = new URLSearchParams(location.hash.slice(1));
  if (callback.has('access_token') || callback.has('error_code')) {
    history.replaceState(null, '', location.pathname + location.search);
    resendButton.hidden = !callback.has('error_code');
    message.textContent = callback.has('error_code')
      ? 'O link de confirmação não pôde ser usado.'
      : 'E-mail confirmado. Entre com seu e-mail e senha.';
  }

  modeButton.addEventListener('click', () => setMode(!create));
  resendButton.addEventListener('click', async () => {
    if (busy || !email.reportValidity()) return;
    setBusy(true);
    message.textContent = 'Solicitando um novo link de confirmação…';
    try {
      await LunaAuth.resendConfirmation(email.value);
      message.textContent = 'Se o cadastro estiver pendente, confira o novo link no e-mail. Veja também a pasta de spam.';
    } catch (error) {
      message.textContent = error.message;
    } finally {
      setBusy(false);
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    if (create && password.value !== repeat.value) {
      message.textContent = 'As senhas não coincidem.';
      return;
    }

    const options = {
      legacyId: legacyProfile.value.startsWith('profile:') ? legacyProfile.value.slice(8) : '',
      legacyPassword: legacyPassword.value,
      previousPassword: previousPassword.value
    };
    const authenticate = create ? LunaAuth.register : LunaAuth.signIn;
    message.textContent = create ? 'Criando sua conta…' : 'Entrando na sua conta…';
    setBusy(true);
    try {
      const signedIn = await authenticate(email.value, password.value, options);
      if (signedIn) return;
      setMode(false);
      password.value = '';
      legacyPassword.value = '';
      resendButton.hidden = false;
      message.textContent = 'Confira seu e-mail para confirmar o cadastro. Depois, entre com sua senha.';
    } catch (error) {
      if (create && error.accountCreated) setMode(false);
      message.textContent = error.message;
      if (error.code === 'email_not_confirmed') resendButton.hidden = false;
      if (error.code === 'previous_password_required') {
        previousPasswordRow.hidden = false;
        previousPassword.required = true;
        previousPassword.value = '';
      }
    } finally {
      setBusy(false);
    }
    if (!previousPasswordRow.hidden) previousPassword.focus();
  });

  if (!LunaAuth.available) {
    setBusy(true);
    message.textContent = 'O login online do Luna ainda precisa ser configurado.';
  }

  const dialog = document.querySelector('#privacy-dialog');
  document.querySelector('#privacy-trigger').onclick = () => dialog.showModal();
  dialog.querySelectorAll('[data-close]').forEach(button => button.onclick = () => dialog.close());
})();
