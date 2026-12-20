import React, { useEffect, useMemo } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  createNavigationContainerRef,
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { ThemeProvider, useTheme, useThemedStyles } from './src/context/ThemeContext';
import { LoginScreen } from './src/screens/LoginScreen';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import { HomeNutritionScreen } from './src/screens/HomeNutritionScreen';
import { TomorrowPlanScreen } from './src/screens/TomorrowPlanScreen';
import { WorkoutScreen } from './src/screens/WorkoutScreen';
import { ProgressScreen } from './src/screens/ProgressScreen';
import { RecipesScreen } from './src/screens/RecipesScreen';
import { CoachChatScreen } from './src/screens/CoachChatScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { colors } from './src/theme/theme';
import { triggerOpenMealLogger } from './src/utils/deepLinkActions';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef<Record<string, object | undefined>>();

const MainTabs: React.FC = () => {
  const { palette, isLight } = useTheme();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
          borderTopWidth: 1,
          height: 66,
          paddingBottom: 9,
          paddingTop: 6,
          ...(isLight
            ? Platform.select({
                web: { boxShadow: '0 -2px 12px rgba(15, 23, 42, 0.05)' } as object,
                default: { elevation: 8 },
              })
            : {}),
        },
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.textMuted,
        tabBarLabelStyle: { fontSize: 10, fontWeight: '700', letterSpacing: 0.1 },
        tabBarIcon: ({ color, size, focused }) => {
          let iconName: keyof typeof Ionicons.glyphMap = 'home-outline';
          if (route.name === 'Hoy') iconName = focused ? 'nutrition' : 'nutrition-outline';
          else if (route.name === 'Plan') iconName = focused ? 'sparkles' : 'sparkles-outline';
          else if (route.name === 'Entreno') iconName = focused ? 'barbell' : 'barbell-outline';
          else if (route.name === 'Progreso')
            iconName = focused ? 'trending-up' : 'trending-up-outline';
          else if (route.name === 'Recetas') iconName = focused ? 'book' : 'book-outline';
          else if (route.name === 'Ajustes')
            iconName = focused ? 'settings' : 'settings-outline';
          return <Ionicons name={iconName} size={size - 1} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Hoy" component={HomeNutritionScreen} />
      <Tab.Screen name="Plan" component={TomorrowPlanScreen} />
      <Tab.Screen name="Entreno" component={WorkoutScreen} />
      <Tab.Screen name="Progreso" component={ProgressScreen} />
      <Tab.Screen name="Recetas" component={RecipesScreen} />
      <Tab.Screen name="Ajustes" component={SettingsScreen} />
    </Tab.Navigator>
  );
};

const RootNavigator: React.FC = () => {
  const { user, profile, isLoading } = useAuth();
  const { isLight, palette } = useTheme();
  const styles = useThemedStyles(makeStyles);

  useEffect(() => {
    const handleDeepLink = (url: string | null | undefined) => {
      if (!url) return;
      if (url.includes('log-meal')) {
        if (navigationRef.isReady()) {
          navigationRef.navigate('Tabs', { screen: 'Hoy' });
        }
        triggerOpenMealLogger();
      }
    };

    Linking.getInitialURL()
      .then((initialUrl) => handleDeepLink(initialUrl))
      .catch(() => {});

    const sub = Linking.addEventListener('url', ({ url }) => handleDeepLink(url));
    return () => sub.remove();
  }, []);

  const navTheme = useMemo(() => {
    const base = isLight ? DefaultTheme : DarkTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        background: palette.bg,
        card: palette.surface,
        text: palette.text,
        border: palette.border,
        primary: palette.primary,
      },
    };
  }, [isLight, palette]);

  if (isLoading) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator size="large" color={palette.primary} />
      </View>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  if (!profile || !profile.onboarding_completed) {
    return <OnboardingScreen />;
  }

  return (
    <NavigationContainer ref={navigationRef} theme={navTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Tabs" component={MainTabs} />
        <Stack.Screen name="CoachAI" component={CoachChatScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const AppShell: React.FC = () => {
  const { isLight } = useTheme();
  const styles = useThemedStyles(makeStyles);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const doc = (globalThis as { document?: Document }).document;
    if (!doc || doc.getElementById('pulso-hide-scrollbars')) return;
    const style = doc.createElement('style');
    style.id = 'pulso-hide-scrollbars';
    style.textContent = `
      * { scrollbar-width: none !important; -ms-overflow-style: none !important; }
      *::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
    `;
    doc.head.appendChild(style);
  }, []);

  const content = (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style={isLight ? 'dark' : 'light'} />
        <RootNavigator />
      </AuthProvider>
    </SafeAreaProvider>
  );

  if (Platform.OS === 'web') {
    return (
      <View style={styles.webOuter}>
        <View style={styles.webPhoneFrame}>{content}</View>
      </View>
    );
  }

  return content;
};

export default function App() {
  return (
    <ThemeProvider>
      <AppShell />
    </ThemeProvider>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    splash: {
      flex: 1,
      backgroundColor: colors.bg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    webOuter: {
      flex: 1,
      backgroundColor: colors.webOuterBg,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 16,
    },
    webPhoneFrame: {
      flex: 1,
      width: '100%',
      maxWidth: 430,
      maxHeight: 880,
      borderRadius: 28,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.bg,
    },
  });
