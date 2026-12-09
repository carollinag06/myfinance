import { Link, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { api } from '../../src/api';
import { Field, InlineNotice, PrimaryButton, Screen } from '../../src/ui';
import { colors } from '../../src/theme';
import { POLITICA_SENHA_TEXTO, senhaTemPoliticaValida } from '../../src/passwordPolicy';

type Etapa = 'email' | 'codigo' | 'senha' | 'redefinida';

export default function RecuperarSenhaScreen() {
  const router = useRouter();
  const [etapa, setEtapa] = useState<Etapa>('email');
  const [email, setEmail] = useState('');
  const [desafioId, setDesafioId] = useState('');
  const [token, setToken] = useState('');
  const [codigo, setCodigo] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState('');
  const [loading, setLoading] = useState(false);
  const [segundosReenvio, setSegundosReenvio] = useState(0);
  const emailRef = useRef<TextInput>(null);
  const codigoRef = useRef<TextInput>(null);
  const senhaRef = useRef<TextInput>(null);
  const confirmacaoRef = useRef<TextInput>(null);

  useEffect(() => {
    if (segundosReenvio <= 0) return;
    const timer = setTimeout(() => setSegundosReenvio((valor) => Math.max(0, valor - 1)), 1000);
    return () => clearTimeout(timer);
  }, [segundosReenvio]);

  async function solicitarCodigo() {
    setErro('');
    const emailLimpo = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpo)) {
      setErro('Informe um e-mail válido.');
      return;
    }
    setLoading(true);
    try {
      const resposta = await api.solicitarRecuperacaoSenha(emailLimpo);
      setEmail(emailLimpo);
      setDesafioId(resposta.desafioId);
      setCodigo('');
      setSegundosReenvio(60);
      setEtapa('codigo');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível enviar o código.');
    } finally {
      setLoading(false);
    }
  }

  async function confirmarCodigo() {
    setErro('');
    if (!/^\d{6}$/.test(codigo)) {
      setErro('Digite o código de 6 dígitos enviado ao seu e-mail.');
      return;
    }
    setLoading(true);
    try {
      const resposta = await api.verificarCodigoRecuperacao(desafioId, codigo);
      setToken(resposta.token);
      setEtapa('senha');
    } catch (e) {
      const mensagem = e instanceof Error ? e.message : 'Não foi possível verificar o código.';
      if (/expirad|inválid/i.test(mensagem)) {
        setDesafioId('');
        setCodigo('');
        setEtapa('email');
        setErro('O código expirou ou não é mais válido. Solicite outro para continuar.');
      } else setErro(mensagem);
    } finally {
      setLoading(false);
    }
  }

  async function salvarSenha() {
    setErro('');
    if (!senhaTemPoliticaValida(senha)) {
      setErro(POLITICA_SENHA_TEXTO);
      return;
    }
    if (senha !== confirmacao) {
      setErro('A confirmação da nova senha não corresponde.');
      return;
    }
    setLoading(true);
    try {
      await api.redefinirSenhaRecuperada(token, senha);
      setSenha('');
      setConfirmacao('');
      setToken('');
      setCodigo('');
      setDesafioId('');
      setEtapa('redefinida');
    } catch (e) {
      const mensagem = e instanceof Error ? e.message : 'Não foi possível redefinir a senha.';
      if (/expirad|verifica[cç][aã]o inválida/i.test(mensagem)) {
        setToken('');
        setCodigo('');
        setDesafioId('');
        setEtapa('email');
        setErro('A verificação expirou. Solicite um novo código para continuar.');
      } else setErro(mensagem);
    } finally {
      setLoading(false);
    }
  }

  async function reenviarCodigo() {
    if (loading || segundosReenvio > 0) return;
    setErro('');
    setLoading(true);
    try {
      await api.reenviarCodigoRecuperacao(desafioId);
      setCodigo('');
      setSegundosReenvio(60);
    } catch (e) {
      const mensagem = e instanceof Error ? e.message : 'Não foi possível reenviar o código.';
      if (/expirad|inválid/i.test(mensagem)) {
        setDesafioId('');
        setCodigo('');
        setEtapa('email');
        setErro('O código expirou. Solicite outro para continuar.');
      } else setErro(mensagem);
    } finally {
      setLoading(false);
    }
  }

  function usarOutroEmail() {
    setDesafioId('');
    setCodigo('');
    setSegundosReenvio(0);
    setErro('');
    setEtapa('email');
  }

  return (
    <Screen title="Recuperar senha" subtitle="Verifique sua identidade pelo e-mail cadastrado.">
      <View style={styles.form}>
        {etapa === 'email' ? <>
          <Field ref={emailRef} value={email} onChangeText={(value) => { setEmail(value); setErro(''); }} placeholder="E-mail cadastrado" accessibilityLabel="E-mail cadastrado" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" maxLength={150} returnKeyType="go" onSubmitEditing={() => void solicitarCodigo()} />
          <Text style={styles.hint}>Enviaremos um código de verificação ao e-mail da sua conta.</Text>
          {erro ? <InlineNotice>{erro}</InlineNotice> : null}
          <PrimaryButton label="Enviar código" onPress={() => void solicitarCodigo()} loading={loading} />
        </> : null}
        {etapa === 'codigo' ? <>
          <Text style={styles.hint}>Se o endereço estiver cadastrado, enviaremos um código para {email}. Confira também o spam.</Text>
          <Field ref={codigoRef} value={codigo} onChangeText={(value) => { setCodigo(value.replace(/\D/g, '').slice(0, 6)); setErro(''); }} placeholder="Código de verificação" accessibilityLabel="Código de verificação" keyboardType="number-pad" autoComplete="one-time-code" maxLength={6} returnKeyType="go" onSubmitEditing={() => void confirmarCodigo()} />
          {erro ? <InlineNotice>{erro}</InlineNotice> : null}
          <PrimaryButton label="Verificar código" onPress={() => void confirmarCodigo()} loading={loading} />
          <Pressable onPress={() => void reenviarCodigo()} disabled={loading || segundosReenvio > 0} accessibilityRole="button">
            <Text style={[styles.link, (loading || segundosReenvio > 0) && styles.disabled]}>{segundosReenvio > 0 ? `Reenviar código em ${segundosReenvio}s` : 'Reenviar código'}</Text>
          </Pressable>
          <Pressable onPress={usarOutroEmail} disabled={loading} accessibilityRole="button">
            <Text style={styles.link}>Usar outro e-mail</Text>
          </Pressable>
        </> : null}
        {etapa === 'senha' ? <>
          <Text style={styles.hint}>{POLITICA_SENHA_TEXTO}</Text>
          <Field ref={senhaRef} value={senha} onChangeText={(value) => { setSenha(value); setErro(''); }} placeholder="Nova senha" accessibilityLabel="Nova senha" secureTextEntry autoCapitalize="none" autoComplete="new-password" maxLength={72} returnKeyType="next" onSubmitEditing={() => confirmacaoRef.current?.focus()} />
          <Field ref={confirmacaoRef} value={confirmacao} onChangeText={(value) => { setConfirmacao(value); setErro(''); }} placeholder="Confirme a nova senha" accessibilityLabel="Confirme a nova senha" secureTextEntry autoCapitalize="none" autoComplete="new-password" maxLength={72} returnKeyType="go" onSubmitEditing={() => void salvarSenha()} />
          {erro ? <InlineNotice>{erro}</InlineNotice> : null}
          <PrimaryButton label="Redefinir senha" onPress={() => void salvarSenha()} loading={loading} />
        </> : null}
        {etapa === 'redefinida' ? <>
          <InlineNotice tone="success">Senha redefinida com sucesso. Agora entre com sua nova senha.</InlineNotice>
          <PrimaryButton label="Voltar ao login" onPress={() => router.replace({ pathname: '/(auth)/login', params: { email } })} />
        </> : null}
        {etapa !== 'redefinida' ? <Link href="/(auth)/login" style={styles.link}>Voltar ao login</Link> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14, width: '100%', maxWidth: 420, alignSelf: 'center' },
  hint: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  link: { color: colors.primaryLight, fontWeight: '700', textAlign: 'center', padding: 8 },
  disabled: { opacity: 0.5 },
});
