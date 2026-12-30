import React from 'react';
import { View, ActivityIndicator, Text, TouchableOpacity, Platform, Appearance } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, createNavigationContainerRef, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import RootNavigator from './src/navigation/RootNavigator';
import AuthNavigator from './src/navigation/AuthNavigator';
import CompleteProfileScreen from './src/screens/auth/CompleteProfileScreen';
import VerifyEmailScreen from './src/screens/auth/VerifyEmailScreen';
import PublicPrepScreen from "./src/screens/public/PublicPrepScreen";
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { colors, isDark, themePreference, setTheme, subscribeTheme, getThemeVersion, onBeforeThemeChange } from './src/theme/theme';
import WebShell from './src/components/WebShell';
import { linking, formatDocumentTitle } from './src/navigation/linking';
import LoadingSpinner from "./src/components/LoadingSpinner";
import { PortalHost } from './src/components/Portal';
import Constants from 'expo-constants';
import { pushTarget } from './src/utils/pushRoute';
import * as SplashScreen from 'expo-splash-screen';
import OfflineBanner from './src/components/OfflineBanner';
import { trackScreen } from './src/utils/usage';
import { installGlobalErrorHandlers, setErrorScreen } from './src/utils/errorReport';

installGlobalErrorHandlers();

if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync().catch(() => {});

  if (Constants.executionEnvironment !== 'storeClient') SplashScreen.setOptions({ duration: 220, fade: true });
}
let splashHidden = false;
function hideSplash() {
  if (splashHidden || Platform.OS === 'web') return;
  splashHidden = true;
  SplashScreen.hideAsync().catch(() => {});
}

setTimeout(hideSplash, 4000);

const navigationRef = createNavigationContainerRef<any>();

const navThemeNow = () => ({
  ...(isDark ? DarkTheme : DefaultTheme),
  colors: {
    ...(isDark ? DarkTheme : DefaultTheme).colors,
    primary: colors.primary,
    background: colors.background,
    card: colors.surface,
    text: colors.textPrimary,
    border: colors.border,
    notification: colors.danger,
  },
});

function Gate() {
  const { user, profile, initializing, profileLoading, profileLoadFailed, retryProfileLoad, logOut, needsEmailVerification, isPublicAccount } = useAuth();

  const booting = initializing || (user && profileLoading);

  React.useEffect(() => {
    if (!initializing) hideSplash();
  }, [initializing]);

  if (booting) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <LoadingSpinner large label="Opening CollegeGo…" />
      </View>
    );
  }

  if (!user) return <AuthNavigator />;

  if (!profile && profileLoadFailed) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.background,
          padding: 24,
        }}
      >
        <Text style={{ fontSize: 16, textAlign: 'center', marginBottom: 16, color: colors.textPrimary }}>
          Couldn't load your profile. Check your internet connection and try again.
        </Text>
        <TouchableOpacity
          onPress={retryProfileLoad}
          style={{ backgroundColor: colors.primary, paddingVertical: 12, paddingHorizontal: 28, borderRadius: 12 }}
        >
          <Text style={{ color: colors.onPrimary, fontWeight: '600' }}>Try again</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => logOut()} style={{ marginTop: 16 }}>
          <Text style={{ color: colors.primary }}>Log out</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (isPublicAccount) return <PublicPrepScreen />;
  if (!profile && needsEmailVerification) return <VerifyEmailScreen />;
  if (!profile) return <CompleteProfileScreen />;
  return <RootNavigator/>;
}

export default function App() {
  const themeVersion = React.useSyncExternalStore(subscribeTheme, getThemeVersion, getThemeVersion);
  const savedNav = React.useRef<any>(undefined);
  React.useEffect(
    () =>
      onBeforeThemeChange(() => {
        savedNav.current = navigationRef.isReady() ? navigationRef.getRootState() : undefined;
      }),
    [],
  );
  React.useEffect(() => {
    const sub = Appearance.addChangeListener(() => {
      if (themePreference === 'system') setTheme('system');
    });
    return () => sub.remove();
  }, []);
  const [currentRoute, setCurrentRoute] = React.useState<string | undefined>(undefined);
  const lastTracked = React.useRef<string | undefined>(undefined);
  const syncRoute = () => {
    const name = navigationRef.getCurrentRoute()?.name;
    setCurrentRoute(name);
    setErrorScreen(name);
    if (name !== lastTracked.current) {
      lastTracked.current = name;
      trackScreen(name);
    }
  };

  React.useEffect(() => {

    if (Platform.OS === 'web' || Constants.executionEnvironment === 'storeClient') return;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Notifications = require('expo-notifications');
    const open = (content: any) => {
      const target = pushTarget(content?.title, content?.data ?? null, false);
      if (!target) return;
      const go = () => (navigationRef as any).navigate(target.name, target.params);
      if (navigationRef.isReady()) go();
      else setTimeout(go, 800);
    };
    Notifications.getLastNotificationResponseAsync()
      .then((r: any) => r && open(r.notification.request.content))
      .catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener((r: any) => open(r.notification.request.content));
    return () => sub.remove();
  }, []);

  return (
    <AuthProvider>
      <SafeAreaProvider key={themeVersion}>
        <WebShell navigationRef={navigationRef} currentRoute={currentRoute}>
          <NavigationContainer
            ref={navigationRef}
            theme={navThemeNow()}
            initialState={themeVersion > 0 ? savedNav.current : undefined}
            linking={linking}
            documentTitle={{ formatter: formatDocumentTitle }}
            onReady={syncRoute}
            onStateChange={syncRoute}
          >
            <PortalHost>
              <Gate />
            </PortalHost>
            <StatusBar style={isDark ? "light" : "dark"} />
          </NavigationContainer>
        </WebShell>
        <OfflineBanner />
      </SafeAreaProvider>
    </AuthProvider>
  );
}
