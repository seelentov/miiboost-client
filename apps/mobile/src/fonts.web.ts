// Desktop: the expo-font config plugin embeds the fonts only into native builds, so load them here.
import { Unbounded_700Bold } from '@expo-google-fonts/unbounded/700Bold';
import { GolosText_400Regular } from '@expo-google-fonts/golos-text/400Regular';
import { GolosText_500Medium } from '@expo-google-fonts/golos-text/500Medium';
import { GolosText_600SemiBold } from '@expo-google-fonts/golos-text/600SemiBold';
import { IBMPlexMono_500Medium } from '@expo-google-fonts/ibm-plex-mono/500Medium';
import { IBMPlexMono_600SemiBold } from '@expo-google-fonts/ibm-plex-mono/600SemiBold';
import * as Font from 'expo-font';

export const loadFonts = () =>
  Font.loadAsync({ Unbounded_700Bold, GolosText_400Regular, GolosText_500Medium, GolosText_600SemiBold, IBMPlexMono_500Medium, IBMPlexMono_600SemiBold });
