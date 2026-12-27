// Puro (sem Resend) para poder ser testado sem chave de e-mail.
/** Texto (HTML) do aviso de primeira senha. Puro, para teste. Caminhos citados existem na tela: "Esqueci minha senha" (Login) e Configurações > Segurança. */
export function htmlAvisoSenhaDefinida(nome: string, quando: string, sessoesEncerradas: boolean): string {
  const n = (nome || "").replace(/[<>&"]/g, "");
  const p = 'style="color:#495057;font-size:15px;line-height:1.6"';
  return `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 24px">
        <h2 style="font-size:22px;font-weight:800;color:#0a0a0a;margin-bottom:8px">Senha definida</h2>
        <p ${p}>Olá${n ? " " + n : ""}, uma senha foi definida na sua conta MECPro em ${quando} (horário de Brasília).</p>
        <p ${p}>Foi você? Então não precisa fazer nada. Seu login com Google continua funcionando.${sessoesEncerradas ? " Por segurança, encerramos as outras sessões abertas da sua conta; só o aparelho em que você definiu a senha continua conectado." : ""}</p>
        <p ${p}><strong>Não foi você?</strong> Na tela de login, clique em <strong>Esqueci minha senha</strong> e crie uma nova pelo link que chegar neste e-mail. Isso troca a senha sem precisar da que foi definida. Depois, em Configurações, revise os acessos conectados. (Em Configurações &gt; Segurança, "Atualizar senha" pede a senha atual, então só serve para quem a conhece.)</p>
        <hr style="border:none;border-top:1px solid #e9ecef;margin:24px 0"/>
        <p style="color:#adb5bd;font-size:12px">MECPro — Campaign Intelligence Builder</p>
      </div>
    `;
}

