import 'react-native-url-polyfill/auto';
import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
// Network diagnostics are disabled until a separately consented implementation is available.
const App = require('./App').default;
registerRootComponent(App);
