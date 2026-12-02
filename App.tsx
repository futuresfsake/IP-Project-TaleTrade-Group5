import React, { useState, useEffect, useCallback } from 'react';
import { View, ActivityIndicator, StyleSheet, LogBox } from 'react-native';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getAuth, onAuthStateChanged, onIdTokenChanged, FirebaseAuthTypes } from '@react-native-firebase/auth';

import { AuthNavigator } from './src/navigation/AuthNavigator';
import TabNavigator from './src/navigation/TabNavigator';
import PickAGenreScreen from './src/screens/PickAGenreScreen';
import GenreDetailScreen from './src/screens/GenreDetailScreen';
import BookDetailScreen from './src/screens/BookDetailScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import SearchScreen from './src/screens/SearchScreen';
import MapScreen from './src/screens/map/MapScreen';
import CreateListingScreen from './src/screens/feed/CreateListingScreen';
import { DialogHost } from './src/component/ui/AppDialog';
import ChooseSpotsScreen from './src/screens/feed/ChooseSpotsScreen';
import SuggestSpotScreen from './src/screens/SuggestSpotScreen';
import ChatScreen from './src/screens/chat/ChatScreen';
import NotificationHost from './src/component/chat/NotificationHost';
import { finishPendingUnregister } from './src/services/notificationService';

// Development-only warning banner: hide the map library's own style notices.
LogBox?.ignoreLogs(['MapLibre Native']);

const RootStack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef<any>();

const App = () => {
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState<FirebaseAuthTypes.User | null>(null);
  const [navigationReady, setNavigationReady] = useState(false);

  const openChat = useCallback((peerId: string) => navigationRef.navigate('Chat', { peerId }), []);

  // A sign-out made offline is completed on a later launch.
  useEffect(() => {
    if (!initializing && !user) finishPendingUnregister();
  }, [initializing, user]);

  useEffect(() => {
    const auth = getAuth();

    const authSubscriber = onAuthStateChanged(auth, (userState) => {
      setUser(userState);
      if (initializing) setInitializing(false);
    });

    const userSubscriber = onIdTokenChanged(auth, (userState) => {
      if (userState) setUser(userState);
    });

    // updateProfile + reload (PickAGenreScreen) raise only onUserChanged, not onIdTokenChanged.
    // Without this, a new reader stays on onboarding after picking genres.
    // There is no modular version of onUserChanged, so it is called on the instance.
    const profileSubscriber = auth.onUserChanged((userState) => {
      if (userState) setUser(userState);
    });

    return () => {
      authSubscriber();
      userSubscriber();
      profileSubscriber();
    };
  }, [initializing]);

  if (initializing) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#6C63A8" />
      </View>
    );
  }

  // The notification banner sits outside the navigator, so it needs the provider here.
  return (
    <SafeAreaProvider>
      <NavigationContainer ref={navigationRef} onReady={() => setNavigationReady(true)}>
        <RootStack.Navigator screenOptions={{ headerShown: false }}>
          {user ? (
            !user.displayName ? (
              <RootStack.Screen 
                name="Onboarding" 
                component={PickAGenreScreen} 
                key="onboarding-screen"
              />
            ) : (
              <>
                <RootStack.Screen 
                  name="AppTabs" 
                  component={TabNavigator} 
                  key="main-app-tabs"
                />
              
                <RootStack.Screen 
                  name="UserProfileView" 
                  component={ProfileScreen}
                  key="user-profile-view"
                />

                {/* UPDATED: Dynamic Title based on Genre Name */}
                <RootStack.Screen 
                  name="GenreDetail" 
                  component={GenreDetailScreen} 
                  key="genre-detail-screen"
                />

                {/* Opened from the search bar on Home */}
                <RootStack.Screen
                  name="Search"
                  component={SearchScreen}
                  key="search-screen"
                />

                {/* Opened from Home, Book Detail and Feed posts */}
                <RootStack.Screen
                  name="Map"
                  component={MapScreen}
                  key="meetup-map-screen"
                />

                <RootStack.Screen
                  name="CreateListing"
                  component={CreateListingScreen}
                  key="create-listing-screen"
                />

                {/* Opened from Settings > Meetup preferences */}
                <RootStack.Screen
                  name="SuggestSpot"
                  component={SuggestSpotScreen}
                  key="suggest-spot-screen"
                />

                <RootStack.Screen
                  name="ChooseSpots"
                  component={ChooseSpotsScreen}
                  key="choose-spots-screen"
                />

                {/* Opened from Messages, a reader's profile, book owners and notifications.
                    getId keeps one screen per conversation in the history. */}
                <RootStack.Screen
                  name="Chat"
                  component={ChatScreen}
                  getId={({ params }: any) => params?.peerId}
                  key="chat-screen"
                />

                <RootStack.Screen
                  name="BookDetail"
                  component={BookDetailScreen}
                  key="book-detail-screen"
                />
              </>
            )
          ) : (
            <RootStack.Screen 
              name="Auth" 
              component={AuthNavigator} 
              key="auth-stack"
            />
          )}
        </RootStack.Navigator>
        {navigationReady && user?.displayName ? <NotificationHost uid={user.uid} onOpenChat={openChat} /> : null}
        <DialogHost />
      </NavigationContainer>
    </SafeAreaProvider>
  );
};

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1, 
    backgroundColor: '#F5E9CF', 
    justifyContent: 'center', 
    alignItems: 'center'
  }
});

export default App;