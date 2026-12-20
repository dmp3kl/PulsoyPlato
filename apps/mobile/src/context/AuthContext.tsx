import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { DEFAULT_GEMINI_MODEL } from '../local/localDb';
import { api } from '../services/api';
import { deleteStoredItem, getStoredItem, setStoredItem } from '../services/storage';
import type { Profile, User } from '../types/api';

const SESSION_ACTIVE_KEY = 'kairofit_local_signed_in';

interface AuthContextValue {
  user: User | null;
  profile: Profile | null;
  aiConfigured: boolean;
  geminiModel: string;
  isLoading: boolean;
  setupLocalAccount: (params: {
    name: string;
    geminiApiKey?: string;
    geminiModel?: string;
  }) => Promise<void>;
  updateGeminiSettings: (apiKey: string, model: string) => Promise<void>;
  refreshSession: () => Promise<void>;
  setProfileState: (profile: Profile) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [geminiModel, setGeminiModel] = useState(DEFAULT_GEMINI_MODEL);
  const [isLoading, setIsLoading] = useState(true);

  const hydrate = useCallback(async () => {
    setIsLoading(true);
    try {
      const active = await getStoredItem(SESSION_ACTIVE_KEY);
      if (active === '1') {
        const me = await api.authMe();
        setUser(me.user);
        setProfile(me.profile);
        setAiConfigured(me.aiConfigured);
        setGeminiModel(me.geminiModel);
      } else {
        const creds = await api.getGeminiConfig();
        setAiConfigured(creds.apiKey.length > 0);
        setGeminiModel(creds.model);
      }
    } catch {
      setUser(null);
      setProfile(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const setupLocalAccount = useCallback(
    async (params: { name: string; geminiApiKey?: string; geminiModel?: string }) => {
      const res = await api.authLocalSetup(params);
      await setStoredItem(SESSION_ACTIVE_KEY, '1');
      setUser(res.user);
      setProfile(res.profile);
      setAiConfigured(res.aiConfigured);
      setGeminiModel(res.geminiModel);
    },
    [],
  );

  const updateGeminiSettings = useCallback(async (apiKey: string, model: string) => {
    const saved = await api.saveGeminiConfig(apiKey, model);
    setAiConfigured(saved.apiKey.length > 0);
    setGeminiModel(saved.model);
  }, []);

  const refreshSession = useCallback(async () => {
    const me = await api.authMe();
    setUser(me.user);
    setProfile(me.profile);
    setAiConfigured(me.aiConfigured);
    setGeminiModel(me.geminiModel);
  }, []);

  const signOut = useCallback(async () => {
    await deleteStoredItem(SESSION_ACTIVE_KEY);
    setUser(null);
    setProfile(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        aiConfigured,
        geminiModel,
        isLoading,
        setupLocalAccount,
        updateGeminiSettings,
        refreshSession,
        setProfileState: setProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthProvider');
  }
  return ctx;
}
