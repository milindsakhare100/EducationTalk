//The backend domain
const DOMAIN = 'voicetranslate.online';
const PORT = ''; // Leave as '5002' if connecting to port 5002, or set to '' if using Nginx reverse proxy on standard HTTPS (port 443)

export const BASE_URL = PORT
  ? `https://${DOMAIN}:${PORT}`
  : `https://${DOMAIN}`;

export const WS_URL = PORT ? `wss://${DOMAIN}:${PORT}` : `wss://${DOMAIN}`;

// Legacy RTK query URL (keeping for backward compatibility)
export const base_url = BASE_URL;

// import { Platform } from 'react-native';

// // The Express backend running on port 5002
// const LOCAL_IP = '192.168.0.12'; // Replace with your local IP address

// export const BASE_URL =
//   Platform.OS === 'android'
//     ? `http://${LOCAL_IP}:5002`
//     : `http://localhost:5002`;

// export const WS_URL =
//   Platform.OS === 'android' ? `ws://${LOCAL_IP}:5002` : `ws://localhost:5002`;
