import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_GEMINI_MODEL } from '../local/localDb';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/theme';
import { showAlert } from '../utils/alerts';

export const LoginScreen: React.FC = () => {
  const styles = useThemedStyles(makeStyles);
  const { setupLocalAccount } = useAuth();
  const [name, setName] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.getGeminiConfig().then((cfg) => {
      if (cfg.apiKey) setApiKey(cfg.apiKey);
    });
  }, []);

  const handleEnterWithGemini = async () => {
    const cleanName = name.trim() || 'Mi Perfil';
    const cleanKey = apiKey.trim();

    setBusy(true);
    try {
      if (cleanKey) {
        const check = await api.testGeminiConfig(cleanKey, DEFAULT_GEMINI_MODEL);
        if (!check.ok) {
          showAlert('Clave Gemini inválida', check.message);
          setBusy(false);
          return;
        }
      }
      await setupLocalAccount({
        name: cleanName,
        geminiApiKey: cleanKey,
        geminiModel: DEFAULT_GEMINI_MODEL,
      });
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo iniciar la app.');
    } finally {
      setBusy(false);
    }
  };

  const handleEnterDemo = async () => {
    setBusy(true);
    try {
      await setupLocalAccount({
        name: name.trim() || 'Mi Perfil',
        geminiApiKey: apiKey.trim() || undefined,
      });
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo entrar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.hero}>
            <Image
              source={require('../../assets/icon.png')}
              style={styles.logoImage}
              resizeMode="cover"
            />
            <Text style={styles.brand}>Pulso &amp; Plato</Text>
            <Text style={styles.tagline}>
              100% autónomo en tu teléfono, impulsado directamente por{' '}
              <Text style={{ color: colors.geminiLight, fontWeight: '800' }}>Gemini</Text>
            </Text>
          </View>

          <View style={styles.features}>
            <FeatureItem
              icon="phone-portrait-outline"
              color={colors.primary}
              title="Sin servidores ni PC prendido"
              desc="Todos tus datos viven privados en tu propio Android y la app se conecta directo a Gemini."
            />
            <FeatureItem
              icon="camera-outline"
              color={colors.amber}
              title="Fotos de platos, InBody y capturas del gym"
              desc="Sube una foto de tu plato, tu hoja InBody o tu captura de entreno sin rellenar nada."
            />
            <FeatureItem
              icon="chatbubbles-outline"
              color={colors.geminiLight}
              title="Coach 24/7 que registra y rebalancea"
              desc="Cuéntale qué comiste, pide opciones SOS post-entreno y ajusta automáticamente tu mañana."
            />
          </View>

          <View style={styles.formCard}>
            <Text style={styles.label}>Tu nombre</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="Ej: Sebastián o Camila"
              placeholderTextColor={colors.textMuted}
            />

            <Text style={[styles.label, { marginTop: 6 }]}>
              Tu Gemini API Key (se guarda segura solo en tu teléfono)
            </Text>
            <View style={styles.keyRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={apiKey}
                onChangeText={setApiKey}
                placeholder="AIzaSy..."
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showKey}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowKey((v) => !v)}>
                <Ionicons
                  name={showKey ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
            </View>
            <Text style={styles.helper}>
              Obtén tu clave gratis o Pay-as-you-go en aistudio.google.com/apikey. Puedes cambiarla
              después en Ajustes → Conexión Gemini.
            </Text>

            <TouchableOpacity
              style={[styles.primaryBtn, busy && styles.disabled]}
              onPress={handleEnterWithGemini}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="sparkles" size={18} color={colors.white} />
                  <Text style={styles.primaryBtnText}>
                    {apiKey.trim() ? 'Conectar Gemini y entrar' : 'Entrar a Pulso & Plato'}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {!apiKey.trim() && (
              <TouchableOpacity
                style={styles.demoBtn}
                onPress={handleEnterDemo}
                disabled={busy}
              >
                <Text style={styles.demoBtnText}>Probar ahora sin API Key (Modo Demo)</Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const FeatureItem: React.FC<{
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  title: string;
  desc: string;
}> = ({ icon, color, title, desc }) => {
  const styles = useThemedStyles(makeStyles);
  return (
  <View style={styles.featureCard}>
    <View style={[styles.featureIcon, { backgroundColor: `${color}22` }]}>
      <Ionicons name={icon} size={20} color={color} />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={styles.featureTitle}>{title}</Text>
      <Text style={styles.featureDesc}>{desc}</Text>
    </View>
  </View>
  );
};

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flexGrow: 1, padding: spacing.lg, justifyContent: 'space-between', gap: spacing.md },
  hero: { alignItems: 'center', marginTop: 8, gap: 8 },
  logoImage: {
    width: 78,
    height: 78,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
  },
  brand: { color: colors.text, fontSize: 30, fontWeight: '900', letterSpacing: -0.5 },
  tagline: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 310,
  },
  features: { gap: 10 },
  featureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  featureIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTitle: { color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 2 },
  featureDesc: { color: colors.textSecondary, fontSize: 12, lineHeight: 16 },
  formCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 8,
  },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  keyRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  eyeBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  helper: { color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.gemini,
    paddingVertical: 14,
    borderRadius: radius.md,
    marginTop: 6,
  },
  primaryBtnText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  demoBtn: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  demoBtnText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
