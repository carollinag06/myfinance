import { Ionicons } from '@expo/vector-icons';
import { Link } from 'expo-router';
import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { PasswordField } from '../../src/PasswordField';
import { ContaCriadaSemCodigoError, useAuth } from '../../src/session';
import { ApiError } from '../../src/api';
import { CodigoLoginForm } from '../../src/CodigoLoginForm';
import { colors } from '../../src/theme';
import { Field, InlineNotice, PrimaryButton, Screen } from '../../src/ui';
import { POLITICA_SENHA_TEXTO, SENHA_MAX_BYTES, SENHA_MIN_CARACTERES, senhaTemPoliticaValida, utf8ByteLength } from '../../src/passwordPolicy';

export default function RegisterScreen() {
  const { cadastrar, desafio } = useAuth();
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [error, setError] = useState('');
  const [contaCriada, setContaCriada] = useState(false);
  const [emailExistente, setEmailExistente] = useState(false);
  const [loading, setLoading] = useState(false);
  // Field precisa usar forwardRef (src/ui) para que emailRef funcione.
  const emailRef = useRef<TextInput>(null);
  const senhaRef = useRef<TextInput>(null);
  const confirmacaoRef = useRef<TextInput>(null);

  const senhaBytes = utf8ByteLength(senha);
  const senhaCurta = [...senha].length < SENHA_MIN_CARACTERES;
  const senhaLonga = senhaBytes > SENHA_MAX_BYTES;
  const senhaValida = senhaTemPoliticaValida(senha);

  const hintTexto = senhaLonga
    ? 'Senha muito longa. Encurte um pouco (acentos e emojis ocupam mais espaço).'
    : POLITICA_SENHA_TEXTO;

  async function submit() {
    if (loading) return;
    setError('');
    setContaCriada(false);
    setEmailExistente(false);

    const nomeLimpo = nome.trim();
    const emailLimpo = email.trim().toLowerCase();
    if (!nomeLimpo || !emailLimpo || !senha || !confirmacao) {
      setError('Informe seu nome, e-mail e senha nos campos abaixo.');
      return;
    }
    if (nomeLimpo.length > 100) {
      setError('O nome deve ter até 100 caracteres.');
      return;
    }
    if (emailLimpo.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpo)) {
      setError('Confira o endereço de e-mail.');
      return;
    }
    if (senhaCurta) {
      setError(POLITICA_SENHA_TEXTO);
      return;
    }
    if (senhaLonga) {
      setError('A senha é muito longa. Encurte um pouco e tente novamente.');
      return;
    }
    if (!senhaTemPoliticaValida(senha)) {
      setError(POLITICA_SENHA_TEXTO);
      return;
    }
    if (senha !== confirmacao) {
      setError('As senhas não coincidem.');
      return;
    }

    setLoading(true);
    try {
      await cadastrar(nomeLimpo, emailLimpo, senha);
    } catch (e) {
      if (e instanceof ContaCriadaSemCodigoError) {
        setContaCriada(true);
        setError(e.message);
      } else {
        setError(e instanceof Error ? e.message : 'Não foi possível criar a conta.');
        if (e instanceof ApiError && e.status === 409) setEmailExistente(true);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen scroll={false}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={Platform.OS === 'web' ? styles.content : [styles.content, styles.keyboardContent]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          scrollsChildToFocus
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.container}>
            <View style={styles.header}>
              <View style={styles.logo}>
                <Ionicons name="person-add-outline" size={30} color={colors.primaryLight} />
              </View>
              <Text style={styles.title}>Crie sua conta</Text>
              <Text style={styles.subtitle}>Organize suas finanças em poucos passos.</Text>
            </View>

            {desafio ? <CodigoLoginForm /> : (
            <View style={styles.form}>
              <Field
                value={nome}
                onChangeText={(value) => { setNome(value); setError(''); }}
                placeholder="Nome completo"
                accessibilityLabel="Nome completo"
                autoCapitalize="words"
                autoComplete="name"
                textContentType="name"
                maxLength={100}
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => emailRef.current?.focus()}
              />
              <Field
                ref={emailRef}
                value={email}
                onChangeText={(value) => { setEmail(value); setError(''); setEmailExistente(false); }}
                placeholder="E-mail"
                accessibilityLabel="E-mail"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                maxLength={150}
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => senhaRef.current?.focus()}
              />
              <PasswordField
                ref={senhaRef}
                value={senha}
                onChangeText={(value) => { setSenha(value); setError(''); }}
                placeholder="Senha"
                accessibilityLabel="Senha"
                autoCapitalize="none"
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => confirmacaoRef.current?.focus()}
              />
              <View style={styles.passwordHint}>
                <Ionicons
                  name={senhaValida ? 'checkmark-circle' : senhaLonga ? 'alert-circle' : 'information-circle-outline'}
                  size={16}
                  color={senhaValida ? colors.success : senhaLonga ? colors.danger ?? colors.muted : colors.muted}
                />
                <Text style={styles.hintText}>{hintTexto}</Text>
              </View>
              <PasswordField
                ref={confirmacaoRef}
                value={confirmacao}
                onChangeText={(value) => { setConfirmacao(value); setError(''); }}
                placeholder="Confirme a senha"
                accessibilityLabel="Confirme a senha"
                autoCapitalize="none"
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="go"
                onSubmitEditing={() => { void submit(); }}
              />
              {error ? <InlineNotice>{error}</InlineNotice> : null}
              {contaCriada ? (
                <Link href={{ pathname: '/(auth)/login', params: { email: email.trim().toLowerCase() } }} style={styles.link}>
                  Ir para o login
                </Link>
              ) : null}
              {emailExistente ? (
                <Link href={{ pathname: '/(auth)/login', params: { email: email.trim().toLowerCase() } }} style={styles.link}>
                  Entrar com este e-mail
                </Link>
              ) : null}
              <PrimaryButton label="Criar minha conta" onPress={submit} loading={loading} />
              <Text style={styles.footer}>
                Já tem conta?{' '}
                <Link href="/(auth)/login" style={styles.link}>Entrar</Link>
              </Text>
            </View>)}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', paddingVertical: 16 },
  keyboardContent: { paddingBottom: 24 },
  container: { width: '100%', maxWidth: 420, alignSelf: 'center', gap: 28 },
  header: { alignItems: 'center', gap: 9 },
  logo: {
    width: 66,
    height: 66,
    borderRadius: 22,
    backgroundColor: 'rgba(138,43,226,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 3,
  },
  title: { color: colors.text, fontSize: 27, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 14, textAlign: 'center' },
  form: { gap: 12 },
  passwordHint: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -5, marginLeft: 3 },
  hintText: { color: colors.muted, fontSize: 12 },
  footer: { color: colors.muted, textAlign: 'center', marginTop: 5, lineHeight: 22 },
  link: { color: colors.primaryLight, fontWeight: '700' },
});
