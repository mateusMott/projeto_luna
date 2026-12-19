# Luna — seu espaço para escrever

Aplicação em português com notas, subnotas, modelos, favoritos, revisão offline, lixeira, backup, proteção de notas e gerenciador de senhas. O Supabase Auth autentica as contas por e-mail e senha. O site é servido pelo GitHub Pages.

## Acessar

Abra [Luna](https://mateusmott.github.io/projeto_luna/), escolha **Criar uma conta** e confirme o endereço se receber um e-mail de confirmação. Use o mesmo e-mail e senha em cada aparelho. O cadastro é único e sair de um aparelho encerra somente aquela sessão.

As notas são armazenadas no IndexedDB do aparelho, em um espaço separado para cada conta. Use **Backup** e **Importar** para levar as notas a outro dispositivo. O Supabase recebe as credenciais para autenticação. A senha protege a chave das notas locais com PBKDF2-SHA256 (600.000 iterações), e o navegador criptografa as notas com AES-256-GCM. A chave da sessão fica no sessionStorage da aba até sair ou fechar a aba. Guarde um backup antes de alterar a senha da conta. Ao entrar com a nova senha pela primeira vez num navegador que já tem notas, o Luna pede a senha anterior para abrir e atualizar a chave desse espaço.

## Manter as notas de um perfil local

1. No navegador onde estão as notas, crie sua conta e confirme o e-mail, se solicitado.
2. Na tela de login desse navegador, abra **Já tenho notas neste navegador** antes de enviar o formulário.
3. Selecione seu perfil antigo e informe a senha dele. A senha antiga é validada localmente. Depois da vinculação, basta entrar com o e-mail e a senha da conta.
4. Se você já tem um backup, também pode restaurá-lo usando **Importar**. Quando possível, faça um backup dos perfis antigos antes da atualização, principalmente se você usa mais de um perfil no mesmo navegador.

No primeiro acesso, a vinculação preserva a base de notas do perfil antigo. Se a conta já tem notas nesse navegador, o Luna importa as notas antigas junto às atuais e evita importar o mesmo perfil duas vezes. Se as notas estão em outra URL, exporte o backup lá e importe-o no endereço atual. Os backups preservam a criptografia das notas protegidas e podem conter as demais notas em texto puro. Limpar os dados do navegador remove suas cópias locais.

## Senhas das notas

A senha da conta é diferente da senha mestra do gerenciador. O gerenciador guarda PINs e senhas alfanuméricas, criptografados com AES-GCM e RSA-OAEP, sob a senha mestra. A proteção de notas usa PBKDF2 e AES-GCM e preserva os formatos antigos.

Notas protegidas **antes da criação da senha mestra** também podem entrar no gerenciador. Depois de criar a senha mestra, use **Cadastrar senhas antigas**. O assistente pede a senha atual de cada nota e a verifica antes de guardar. Abrir uma nota com sua senha atual também a cadastra, caso o gerenciador esteja configurado. Não é possível recuperar uma senha antiga desconhecida a partir da nota criptografada.

## Configurar autenticação e publicar

1. Crie ou abra um projeto Supabase dedicado ao Luna. Em **Authentication**, habilite o provedor **Email** e o cadastro. Configure a senha mínima com pelo menos 10 caracteres e mantenha a confirmação de e-mail ativa.
2. Em **Authentication → URL Configuration**, defina **Site URL** como `https://mateusmott.github.io/projeto_luna/` e adicione esse mesmo endereço às URLs de redirecionamento. Configure [SMTP próprio](https://supabase.com/docs/guides/auth/auth-smtp) para confirmar endereços de usuários fora da equipe do projeto. O serviço de e-mail padrão do Supabase atende apenas aos membros da equipe.
3. Preencha `url` e `publishableKey` em `assets/auth-config.js` com a URL do projeto e a chave publicável `sb_publishable_…`. Use somente a chave publicável no código do site.
4. Integre a alteração à branch `main`. O workflow `.github/workflows/pages.yml` valida a configuração, libera na CSP somente a origem Supabase selecionada e publica no GitHub Pages. Se o Pages precisar ser configurado, abra **Settings → Pages → Build and deployment → Source → GitHub Actions** e execute novamente **Publicar Luna no GitHub Pages** em Actions.

A publicação para antes de enviar uma versão sem configuração válida. As contas pertencem ao projeto Supabase selecionado. Preserve esse projeto ao atualizar o site.

## Desenvolver

Para testar o login localmente com um projeto de testes, preencha a configuração e substitua, na sua cópia de `index.html`, `connect-src 'none'` por `connect-src https://SEU-PROJETO.supabase.co`. Adicione a URL local às URLs de redirecionamento autorizadas no Supabase e sirva a raiz por HTTP:

```sh
python3 -m http.server 8000
```

Abra `http://localhost:8000/`. Em produção use HTTPS, necessário para as APIs de criptografia. Os caminhos relativos permitem servir tanto na raiz quanto em `/projeto_luna/`.

- `index.html` e `assets/local-login.js` implementam login, cadastro e vinculação de perfis antigos.
- `assets/auth-config.js` configura a origem e a chave publicável do Supabase.
- `assets/local-auth.js` implementa autenticação e criptografia das notas locais.
- `app/index.html` e `assets/app-session.js` cuidam das notas e da saída da sessão.
- `assets/cursor.js` implementa o cursor personalizado.

DM Sans e Cormorant Garamond são distribuídas sob SIL OFL. As licenças estão em `assets/`. Dicionários e suas licenças são incorporados no HTML da aplicação.
