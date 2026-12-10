import * as SecureStore from 'expo-secure-store';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { ApiError, api, setAccessToken, Usuario } from './api';

interface Session {
  token: string;
  usuario: Usuario;
}

export class ContaCriadaSemCodigoError extends Error {
  constructor(
    message = 'Sua conta foi criada, mas não conseguimos enviar o código. Entre pelo login para receber um novo.',
  ) {
    super(message);
    this.name = 'ContaCriadaSemCodigoError';
    Object.setPrototypeOf(this, ContaCriadaSemCodigoError.prototype);
  }
}

/** O e-mail já tem conta (por exemplo, criada com o Google) e a senha informada não entrou. */
export class ContaJaExisteError extends Error {
  constructor(
    message = 'Este e-mail já tem uma conta. Se você criou com o Google, use "Entrar com Google" na tela de login. Se não, confira a senha.',
  ) {
    super(message);
    this.name = 'ContaJaExisteError';
    Object.setPrototypeOf(this, ContaJaExisteError.prototype);
  }
}

interface AuthContextValue {
  usuario: Usuario | null;
  pronto: boolean;
  entrar: (email: string, senha: string) => Promise<void>;
  entrarComGoogle: (idToken: string) => Promise<void>;
  /** Identificador da etapa de código pendente (login em duas etapas). */
  desafio: string | null;
  confirmarCodigo: (codigo: string) => Promise<void>;
  reenviarCodigo: () => Promise<void>;
  cancelarCodigo: () => void;
  cadastrar: (nome: string, email: string, senha: string) => Promise<void>;
  sair: () => Promise<void>;
  atualizarUsuario: (usuario: Usuario) => Promise<void>;
}

const SESSION_KEY = 'myfinance.session.v1';
const AuthContext = createContext<AuthContextValue | null>(null);

async function readSession(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(SESSION_KEY);
  }
  return SecureStore.getItemAsync(SESSION_KEY);
}

async function writeSession(value: string | null) {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return;
    if (value === null) window.localStorage.removeItem(SESSION_KEY);
    else window.localStorage.setItem(SESSION_KEY, value);
    return;
  }
  if (value === null) await SecureStore.deleteItemAsync(SESSION_KEY);
  else await SecureStore.setItemAsync(SESSION_KEY, value);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [pronto, setPronto] = useState(false);
  const [desafio, setDesafio] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void readSession()
      .then((raw) => {
        if (!raw) return;
        const session = JSON.parse(raw) as Session;
        setAccessToken(session.token);
        if (mounted) setUsuario(session.usuario);
      })
      .catch(() => {
        void writeSession(null);
      })
      .finally(() => {
        if (mounted) setPronto(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const entrar = useCallback(async (email: string, senha: string) => {
    // Login comum valida as credenciais e abre a sessão sem etapa de código.
    const resposta = await api.login(email.trim().toLowerCase(), senha);
    await writeSession(JSON.stringify(resposta));
    setAccessToken(resposta.token);
    setUsuario(resposta.usuario);
  }, []);

  const confirmarCodigo = useCallback(async (codigo: string) => {
    if (!desafio) throw new Error('Entre novamente para receber um código.');
    let session;
    try {
      session = await api.verificarCodigoLogin(desafio, codigo);
    } catch (e) {
      // Código expirado ou bloqueado: volta para a senha.
      // 410 = expirado. Ajuste o status ao que o seu backend devolve; o texto fica como reserva.
      const expirado =
        (e instanceof ApiError && e.status === 410) ||
        (e instanceof Error && /Entre novamente/.test(e.message));
      if (expirado) setDesafio(null);
      throw e;
    }
    await writeSession(JSON.stringify(session));
    setAccessToken(session.token);
    setDesafio(null);
    setUsuario(session.usuario);
  }, [desafio]);

  const reenviarCodigo = useCallback(async () => {
    if (!desafio) throw new Error('Entre novamente para receber um código.');
    await api.reenviarCodigoLogin(desafio);
  }, [desafio]);

  const cancelarCodigo = useCallback(() => setDesafio(null), []);

  const entrarComGoogle = useCallback(async (idToken: string) => {
    const session = await api.loginGoogle(idToken);
    await writeSession(JSON.stringify(session));
    setAccessToken(session.token);
    setUsuario(session.usuario);
  }, []);

  const cadastrar = useCallback(async (nome: string, email: string, senha: string) => {
    try {
      const resposta = await api.register(nome.trim(), email.trim().toLowerCase(), senha);
      setDesafio(resposta.desafioId);
      return;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) throw e;
      // Conta já existe: só segue se a senha informada for a da conta.
      if (e instanceof ApiError && e.status === 409) {
        try {
          await entrar(email, senha);
        } catch (loginErr) {
          // Conta criada só com Google (sem senha) ou senha diferente.
          if (loginErr instanceof ApiError && (loginErr.status === 400 || loginErr.status === 401)) {
            throw new ContaJaExisteError();
          }
          throw loginErr;
        }
        return;
      }
      throw e;
    }
  }, []);

  const sair = useCallback(async () => {
    setDesafio(null);
    setAccessToken(null);
    setUsuario(null);
    await writeSession(null);
    if (Platform.OS !== 'web') await GoogleSignin.signOut().catch(() => {});
  }, []);

  const atualizarUsuario = useCallback(async (updated: Usuario) => {
    const raw = await readSession();
    if (!raw) {
      setUsuario(updated);
      return;
    }
    const session = JSON.parse(raw) as Session;
    const next = { ...session, usuario: updated };
    await writeSession(JSON.stringify(next));
    setUsuario(updated);
  }, []);

  const value = useMemo(() => ({
    usuario,
    pronto,
    entrar,
    entrarComGoogle,
    cadastrar,
    sair,
    atualizarUsuario,
    desafio,
    confirmarCodigo,
    reenviarCodigo,
    cancelarCodigo,
  }), [usuario, pronto, entrar, entrarComGoogle, cadastrar, sair, atualizarUsuario, desafio, confirmarCodigo, reenviarCodigo, cancelarCodigo]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return context;
}
