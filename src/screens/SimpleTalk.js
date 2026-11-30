import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Modal,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import LiveAudioStream from 'react-native-live-audio-stream';
import RNFS from 'react-native-fs';
import Sound from 'react-native-sound';
import { useGeminiLive } from '../hooks/useGeminiLive';
import { decodeBase64, encodeBase64, pcmToWav } from '../utils/audioUtils';

const CUSTOMER_NAME = 'Student';

const SimpleTalk = () => {
  const [messages, setMessages] = useState([]);
  const scrollRef = useRef(null);
  const [liveActive, setLiveActive] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [liveInput, setLiveInput] = useState('');
  const [liveOutput, setLiveOutput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const listeningRef = useRef(false);
  const pcmQueueRef = useRef([]);
  const flushTimerRef = useRef(null);
  const activeSoundRef = useRef(null);
  const geminiLiveRef = useRef(null);
  const audioSegmentQueueRef = useRef([]);
  const isPlayingSegmentRef = useRef(false);
  const micStoppedForPlaybackRef = useRef(false);
  const turnCompleteRef = useRef(false);
  const playNextSegmentRef = useRef(null);
  const flushPcmBufferRef = useRef(null);
  const audioStreamInitializedRef = useRef(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [language, setLanguage] = useState('hi');
  const [showLanguageModal, setShowLanguageModal] = useState(false);

  const initializeLiveAudioStream = () => {
    if (audioStreamInitializedRef.current) return;

    LiveAudioStream.init({
      sampleRate: 16000,
      channels: 1,
      bitsPerSample: 16,
      audioSource: 6,
      bufferSize: 4096,
      wavFile: 'student_recording.wav',
    });
    audioStreamInitializedRef.current = true;
  };

  const languages = [
    { code: 'hi', label: 'Hindi', nativeLabel: 'हिंदी' },
    { code: 'en', label: 'English', nativeLabel: 'English' },
    { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी' },
  ];

  const activeLanguage = languages.find((item) => item.code === language) || languages[0];

  const flushPcmBuffer = () => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    if (pcmQueueRef.current.length === 0) return;

    const chunks = pcmQueueRef.current;
    pcmQueueRef.current = [];
    try {
      const decoded = chunks.map(decodeBase64);
      let total = 0;
      decoded.forEach((chunk) => { total += chunk.length; });
      const merged = new Uint8Array(total);
      let offset = 0;
      decoded.forEach((chunk) => {
        merged.set(chunk, offset);
        offset += chunk.length;
      });

      audioSegmentQueueRef.current.push(pcmToWav(encodeBase64(merged), 24000));
      if (!isPlayingSegmentRef.current) playNextSegmentRef.current?.();
    } catch (_) { }
  };
  flushPcmBufferRef.current = flushPcmBuffer;

  const playNextSegment = () => {
    if (audioSegmentQueueRef.current.length === 0) {
      if (turnCompleteRef.current) {
        isPlayingSegmentRef.current = false;
        micStoppedForPlaybackRef.current = false;
        turnCompleteRef.current = false;
        setIsSpeaking(false);
        if (listeningRef.current) {
          try { LiveAudioStream.start(); } catch (_) { }
        }
      }
      isPlayingSegmentRef.current = false;
      return;
    }

    isPlayingSegmentRef.current = true;
    setIsSpeaking(true);
    const wavBase64 = audioSegmentQueueRef.current.shift();
    if (!wavBase64) {
      isPlayingSegmentRef.current = false;
      return;
    }

    const filePath = `${RNFS.CachesDirectoryPath}/student_voice_${Date.now()}.wav`;
    RNFS.writeFile(filePath, wavBase64, 'base64')
      .then(() => {
        Sound.setCategory('Playback');
        const sound = new Sound(filePath, '', (error) => {
          if (error) {
            RNFS.unlink(filePath).catch(() => { });
            playNextSegmentRef.current?.();
            return;
          }
          activeSoundRef.current = sound;
          sound.play((success) => {
            if (!success) { }
            sound.release();
            activeSoundRef.current = null;
            RNFS.unlink(filePath).catch(() => { });
            if (pcmQueueRef.current.length > 0) flushPcmBufferRef.current?.();
            playNextSegmentRef.current?.();
          });
        });
      })
      .catch(() => playNextSegmentRef.current?.());
  };
  playNextSegmentRef.current = playNextSegment;

  const geminiLive = useGeminiLive({
    onReady: () => {
      try {
        LiveAudioStream.start();
      } catch (error) {
        console.warn('[SimpleTalk] Live audio start failed:', error);
        listeningRef.current = false;
        setConnecting(false);
        setLiveActive(false);
        setIsListening(false);
        Alert.alert(
          'Microphone error',
          'Could not start the microphone. Check its permission and try again.'
        );
        geminiLiveRef.current?.disconnect();
        return;
      }
      setConnecting(false);
      setLiveActive(true);
      listeningRef.current = true;
      setIsListening(true);
    },
    onInputTranscription: (_text, accumulated) => setLiveInput(accumulated),
    onOutputTranscription: (_text, accumulated) => setLiveOutput(accumulated),
    onAudioChunk: (chunk) => {
      if (!micStoppedForPlaybackRef.current) {
        micStoppedForPlaybackRef.current = true;
        turnCompleteRef.current = false;
        setIsSpeaking(true);
        try { LiveAudioStream.stop(); } catch (_) { }
      }
      pcmQueueRef.current.push(chunk);
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      flushTimerRef.current = setTimeout(() => flushPcmBufferRef.current?.(), 150);
    },
    onTurnComplete: (result) => {
      turnCompleteRef.current = true;
      flushPcmBufferRef.current?.();
      const userText = result.inputText?.trim();
      const aiText = result.outputText?.trim();
      if (userText || aiText) {
        setMessages((current) => [
          ...current,
          ...(userText ? [{ id: Date.now(), sender: 'customer', text: userText }] : []),
          ...(aiText ? [{ id: Date.now() + 1, sender: 'assistant', text: aiText }] : []),
        ]);
      }
      setLiveInput('');
      setLiveOutput('');
    },
    onInterrupted: () => {
      if (activeSoundRef.current) {
        try {
          activeSoundRef.current.stop();
          activeSoundRef.current.release();
        } catch (_) { }
        activeSoundRef.current = null;
      }
      pcmQueueRef.current = [];
      audioSegmentQueueRef.current = [];
      isPlayingSegmentRef.current = false;
      micStoppedForPlaybackRef.current = false;
      turnCompleteRef.current = false;
      setIsSpeaking(false);
      if (listeningRef.current) {
        try { LiveAudioStream.start(); } catch (_) { }
      }
    },
    onError: () => {
      pcmQueueRef.current = [];
      audioSegmentQueueRef.current = [];
      isPlayingSegmentRef.current = false;
      micStoppedForPlaybackRef.current = false;
      setIsSpeaking(false);
      setConnecting(false);
      setLiveActive(false);
      listeningRef.current = false;
      setIsListening(false);
      LiveAudioStream.stop();
    },
    onClose: () => {
      pcmQueueRef.current = [];
      audioSegmentQueueRef.current = [];
      isPlayingSegmentRef.current = false;
      micStoppedForPlaybackRef.current = false;
      setIsSpeaking(false);
      setConnecting(false);
      setLiveActive(false);
      listeningRef.current = false;
      setIsListening(false);
    },
  });
  geminiLiveRef.current = geminiLive;

  useEffect(() => {
    LiveAudioStream.on('data', (chunk) => {
      if (listeningRef.current && !micStoppedForPlaybackRef.current) {
        geminiLiveRef.current?.sendAudio(chunk);
      }
    });

    return () => {
      LiveAudioStream.stop();
      geminiLiveRef.current?.disconnect();
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      activeSoundRef.current?.release();
    };
  }, []);

  useEffect(() => {
    if (liveActive || connecting) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.22, duration: 450, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 450, useNativeDriver: true }),
        ])
      ).start();
    } else {
      pulseAnim.setValue(1);
    }
  }, [liveActive, connecting, pulseAnim]);

  const toggleLiveCall = async () => {
    if (liveActive) {
      geminiLive.disconnect();
      LiveAudioStream.stop();
      if (activeSoundRef.current) {
        try {
          activeSoundRef.current.stop();
          activeSoundRef.current.release();
        } catch (_) { }
        activeSoundRef.current = null;
      }
      pcmQueueRef.current = [];
      audioSegmentQueueRef.current = [];
      isPlayingSegmentRef.current = false;
      micStoppedForPlaybackRef.current = false;
      turnCompleteRef.current = false;
      setIsSpeaking(false);
      listeningRef.current = false;
      setIsListening(false);
      setLiveActive(false);
      return;
    }

    if (Platform.OS === 'android') {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
        {
          title: 'Microphone permission',
          message: 'Education Talk needs microphone access for live conversation.',
          buttonPositive: 'Allow',
          buttonNegative: 'Cancel',
        }
      );
      if (granted !== PermissionsAndroid.RESULTS.GRANTED) return;
    }

    setConnecting(true);
    try {
      initializeLiveAudioStream();

      const languageInstruction = language === 'mr'
        ? 'मराठी भाषेत सरल आणि आदरपूर्वक बोला.'
        : language === 'en'
          ? 'Speak in simple and friendly English.'
          : 'सरल और दोस्ताना हिंदी में बोलें.';
      const greetingPrompt = language === 'mr'
        ? `Hello ${CUSTOMER_NAME}! मी Education Talk आहे. तुम्ही अभ्यास किंवा शिक्षणाशी संबंधित काहीही विचारू शकता.`
        : language === 'en'
          ? `Hello ${CUSTOMER_NAME}! I am Education Talk. You can ask me anything related to studies.`
          : `Hello ${CUSTOMER_NAME}! मैं Education Talk हूँ। पढ़ाई से संबंधित कोई भी बात पूछ सकते हैं।`;

      await geminiLive.connect(
        `You are Education Talk. Speak warmly and simply with ${CUSTOMER_NAME}. ${languageInstruction}`,
        greetingPrompt
      );
    } catch (_) {
      setConnecting(false);
    }
  };

  const refreshConversation = () => {
    if (liveActive) {
      geminiLive.disconnect();
      LiveAudioStream.stop();
    }
    if (activeSoundRef.current) {
      try {
        activeSoundRef.current.stop();
        activeSoundRef.current.release();
      } catch (_) { }
      activeSoundRef.current = null;
    }
    pcmQueueRef.current = [];
    audioSegmentQueueRef.current = [];
    isPlayingSegmentRef.current = false;
    micStoppedForPlaybackRef.current = false;
    turnCompleteRef.current = false;
    listeningRef.current = false;
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    setMessages([]);
    setLiveInput('');
    setLiveOutput('');
    setIsListening(false);
    setIsSpeaking(false);
    setConnecting(false);
    setLiveActive(false);
  };

  const selectLanguage = (code) => {
    if (liveActive) {
      geminiLive.disconnect();
      LiveAudioStream.stop();
      listeningRef.current = false;
      setLiveActive(false);
      setIsListening(false);
      setIsSpeaking(false);
    }
    setLanguage(code);
    setShowLanguageModal(false);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <View style={styles.header}>
        <View style={styles.avatar}>
          <MaterialCommunityIcons name="sprout" size={25} color="#FFFFFF" />
        </View>

        <Modal
          visible={showLanguageModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowLanguageModal(false)}
        >
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setShowLanguageModal(false)}
          >
            <View style={styles.languageSheet}>
              <Text style={styles.languageTitle}>Select language</Text>
              {languages.map((item) => (
                <TouchableOpacity
                  key={item.code}
                  style={[
                    styles.languageOption,
                    language === item.code && styles.languageOptionActive,
                  ]}
                  onPress={() => selectLanguage(item.code)}
                >
                  <Text
                    style={[
                      styles.languageOptionText,
                      language === item.code && styles.languageOptionTextActive,
                    ]}
                  >
                    {item.nativeLabel}
                  </Text>
                  {language === item.code ? (
                    <MaterialCommunityIcons name="check-circle" size={20} color="#1B5E20" />
                  ) : null}
                </TouchableOpacity>
              ))}
            </View>
          </TouchableOpacity>
        </Modal>
        <View>
          <Text style={styles.name}>{CUSTOMER_NAME}</Text>
          <Text style={styles.status}>Talk Student</Text>
        </View>
        <View style={styles.liveStatus}>
          <View style={[styles.statusDot, liveActive && styles.statusDotActive]} />
          <Text style={styles.statusText}>{liveActive ? 'Live' : 'Ready'}</Text>
        </View>
        <TouchableOpacity
          style={styles.languageButton}
          onPress={() => setShowLanguageModal(true)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <MaterialCommunityIcons name="translate" size={19} color="#1B5E20" />
          <Text style={styles.languageButtonText}>{activeLanguage.code.toUpperCase()}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.refreshButton}
          onPress={refreshConversation}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityLabel="Refresh conversation"
        >
          <MaterialCommunityIcons name="refresh" size={22} color="#1B5E20" />
        </TouchableOpacity>
      </View>

      <View style={styles.body}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.messages}
          keyboardShouldPersistTaps="handled"
        >
          {messages.map((item) => (
            <View
              key={item.id}
              style={[
                styles.message,
                item.sender === 'customer'
                  ? styles.customerMessage
                  : styles.assistantMessage,
              ]}
            >
              <Text
                style={[
                  styles.messageText,
                  item.sender === 'customer' && styles.customerMessageText,
                ]}
              >
                {item.text}
              </Text>
            </View>
          ))}
          {isListening && (liveInput || liveOutput) ? (
            <View style={styles.liveBubble}>
              {liveInput ? <Text style={styles.liveText}>You: {liveInput}</Text> : null}
              {liveOutput ? <Text style={styles.liveText}>Student: {liveOutput}</Text> : null}
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.voiceController}>
          <Animated.View style={[styles.micPulse, { transform: [{ scale: pulseAnim }] }]} />
          <TouchableOpacity
            style={[styles.micButton, liveActive && styles.micButtonActive]}
            onPress={toggleLiveCall}
            disabled={connecting}
          >
            {connecting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <MaterialCommunityIcons
                name={liveActive ? 'phone-hangup' : 'microphone'}
                size={32}
                color="#FFFFFF"
              />
            )}
          </TouchableOpacity>
          <Text style={styles.micText}>
            {connecting
              ? 'Connecting...'
              : liveActive
                ? (isSpeaking ? 'AI speaking' : 'Tap to end call')
                : 'Tap to speak'}
          </Text>
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  header: {
    height: 76,
    paddingHorizontal: 18,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#1B5E20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  name: {
    color: '#0F172A',
    fontSize: 17,
    fontWeight: '700',
  },
  status: {
    color: '#64748B',
    fontSize: 13,
    marginTop: 2,
  },
  liveStatus: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#94A3B8',
    marginRight: 6,
  },
  statusDotActive: {
    backgroundColor: '#10B981',
  },
  statusText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '700',
  },
  languageButton: {
    height: 38,
    minWidth: 56,
    borderRadius: 19,
    marginLeft: 8,
    paddingHorizontal: 8,
    backgroundColor: '#E8F5E9',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  languageButtonText: {
    color: '#1B5E20',
    fontSize: 11,
    fontWeight: '800',
    marginLeft: 3,
  },
  refreshButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    marginLeft: 10,
    backgroundColor: '#E8F5E9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  languageSheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
  },
  languageTitle: {
    color: '#0F172A',
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 10,
  },
  languageOption: {
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  languageOptionActive: {
    backgroundColor: '#E8F5E9',
    borderColor: '#86EFAC',
  },
  languageOptionText: {
    color: '#334155',
    fontSize: 16,
    fontWeight: '700',
  },
  languageOptionTextActive: {
    color: '#1B5E20',
  },
  body: {
    flex: 1,
  },
  messages: {
    padding: 16,
    paddingBottom: 24,
  },
  message: {
    maxWidth: '82%',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  assistantMessage: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  customerMessage: {
    alignSelf: 'flex-end',
    backgroundColor: '#1B5E20',
  },
  messageText: {
    color: '#0F172A',
    fontSize: 15,
    lineHeight: 21,
  },
  customerMessageText: {
    color: '#FFFFFF',
  },
  liveBubble: {
    alignSelf: 'stretch',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 14,
    padding: 12,
    marginTop: 4,
  },
  liveText: {
    color: '#166534',
    fontSize: 14,
    lineHeight: 20,
  },
  voiceController: {
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  micPulse: {
    position: 'absolute',
    top: 10,
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#DCFCE7',
  },
  micButton: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#1B5E20',
    justifyContent: 'center',
    alignItems: 'center',
  },
  micButtonActive: {
    backgroundColor: '#DC2626',
  },
  micText: {
    marginTop: 6,
    color: '#64748B',
    fontSize: 12,
    fontWeight: '700',
  },
});

export default SimpleTalk;
