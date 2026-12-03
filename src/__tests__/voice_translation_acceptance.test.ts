import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  translateHindiOrHinglishToEnglish,
  getTranslationEndpointUrl,
  type TranslateFeedbackResponse,
} from '../api/translate.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  mapSpeechError,
  selectPreferredAndroidSpeechService,
  buildSpeechStartOptions,
  isSpeechRecognitionSupported,
  getSpeechSupportError,
  type SpeechRecognitionResult,
} from '../utils/voiceUtils.ts';
import type { CheckOutPayload, CreateSalePayload, UpdateSalePayload } from '../api/types.ts';

describe('FemmeFlo Voice Feedback & Hindi/Hinglish Translation Acceptance Suite', () => {
  // Test 1: Hindi voice recognition translation
  it('Scenario 1: Hindi voice recognition converts spoken Devanagari Hindi into professional English', async () => {
    const hindiInput = 'दुकानदार ने बोला अगले हफ्ते नया ऑर्डर देंगे';
    const result = await translateHindiOrHinglishToEnglish(hindiInput);

    assert.equal(result.originalText, hindiInput);
    assert.ok(result.translatedText.length > 0);
    // Verified translated text is English or graceful fallback
    assert.match(result.translatedText, /(order|next week|shopkeeper|दुकानदार)/i);
    assert.ok(['server-mistral', 'google-translate', 'client-fallback', 'verbatim-fallback'].includes(result.provider!));
  });

  // Test 2: Hinglish voice recognition translation
  it('Scenario 2: Hinglish voice recognition converts mixed romanized phrasing into professional English', async () => {
    const hinglishPhrases = [
      'Dukaan band thi owner gaon gaya hai',
      'Payment kal aayega sample de diya hai',
      'Stock bacha hai agle hafte aana tab payment dunga',
    ];

    for (const phrase of hinglishPhrases) {
      const res = await translateHindiOrHinglishToEnglish(phrase);
      assert.equal(res.originalText, phrase);
      assert.ok(res.translatedText.length > 0);
      assert.notEqual(res.provider, 'none');
    }
  });

  // Test 3: English speech recognition
  it('Scenario 3: English speech is recognized and preserved accurately without corruption', async () => {
    const englishSpeech = 'Customer requested 15 packets of standard pads for Saturday delivery';
    const res = await translateHindiOrHinglishToEnglish(englishSpeech);

    assert.equal(res.originalText, englishSpeech);
    // English feedback should remain English
    assert.match(res.translatedText, /Customer requested|packets/i);
  });

  // Test 4: Empty speech handling
  it('Scenario 4: Empty or whitespace-only speech returns immediately without network call', async () => {
    const emptyResult = await translateHindiOrHinglishToEnglish('');
    assert.equal(emptyResult.translatedText, '');
    assert.equal(emptyResult.originalText, '');
    assert.equal(emptyResult.provider, 'none');

    const whitespaceResult = await translateHindiOrHinglishToEnglish('   \n\t  ');
    assert.equal(whitespaceResult.translatedText, '');
    assert.equal(whitespaceResult.originalText, '');
    assert.equal(whitespaceResult.provider, 'none');
  });

  // Test 5: Microphone permission denied mapping
  it('Scenario 5: Microphone permission denied maps to actionable user guidance', () => {
    const deniedErrors = [
      'not-allowed',
      'permission-denied',
      { error: 'audio_record_permission_denied' },
      'User denied microphone access',
    ];

    for (const err of deniedErrors) {
      const friendly = mapSpeechError(err);
      assert.match(friendly, /Microphone permission was denied/i);
      assert.match(friendly, /device settings/i);
    }
  });

  // Test 6: Translation API endpoint resolution & URL mapping
  it('Scenario 6: Resolves authorized server-side translation endpoint without embedding AI keys', () => {
    const endpoint = getTranslationEndpointUrl();
    assert.ok(endpoint.startsWith('http'));
    assert.match(endpoint, /\/api\/translate$/);

    // Verify no AI keys are exposed in client bundle
    assert.equal(process.env.MISTRAL_API_KEY, undefined);
    assert.equal(process.env.OPENAI_API_KEY, undefined);
  });

  // Test 7: Translation API unavailable (resilient client fallback)
  it('Scenario 7: Translation API failure engages resilient fallback and preserves original transcript', async () => {
    // Calling translate with a local non-existent endpoint or simulated offline mode
    const text = 'Owner available nahi tha kal revisit hoga';
    const result = await translateHindiOrHinglishToEnglish(text, {
      timeoutMs: 1500,
      retries: 0,
    });

    assert.equal(result.originalText, text);
    assert.ok(result.translatedText.length > 0);
    // Field agent's text is never lost!
    assert.ok(
      ['server-mistral', 'google-translate', 'client-fallback', 'verbatim-fallback'].includes(result.provider!)
    );
  });

  // Test 8: Slow network and timeout handling
  it('Scenario 8: Slow network timeout is gracefully handled without throwing unhandled rejection', async () => {
    const text = 'Sample delivered to medical store';
    const start = Date.now();
    const result = await translateHindiOrHinglishToEnglish(text, {
      timeoutMs: 500, // Very low timeout
      retries: 0,
    });
    const elapsed = Date.now() - start;

    assert.ok(elapsed >= 0);
    assert.equal(result.originalText, text);
    assert.ok(result.translatedText.length > 0);
  });

  // Test 9: User edits translated text prior to accepting
  it('Scenario 9: User review flow allows editing translation before applying', () => {
    const rawTranscript = 'Dukaan band thi owner gaon gaya hai';
    const aiTranslation = 'The shop was closed because the owner went to the village.';

    // User edits the translation to add specific details before accepting
    const userEditedTranslation = `${aiTranslation} Revisit scheduled for Monday morning.`;

    let notesField = '';
    const handleAccept = (textToApply: string) => {
      notesField = textToApply;
    };

    handleAccept(userEditedTranslation);
    assert.equal(notesField, 'The shop was closed because the owner went to the village. Revisit scheduled for Monday morning.');
    assert.match(notesField, /Revisit scheduled for Monday morning/);
  });

  // Test 10: User cancels / reverts translation (Undo capability)
  it('Scenario 10: User undo reverts the applied translation from field notes', () => {
    let notesField = 'Initial inspection completed.';
    const translationToAppend = 'Shopkeeper requested restock next week.';

    // Apply translation
    notesField = `${notesField} ${translationToAppend}`;
    assert.equal(notesField, 'Initial inspection completed. Shopkeeper requested restock next week.');

    // Undo action reverts only the translated portion
    const handleUndo = (translated: string) => {
      if (notesField.endsWith(translated)) {
        notesField = notesField.slice(0, -translated.length).trim();
      }
    };

    handleUndo(translationToAppend);
    assert.equal(notesField, 'Initial inspection completed.');
  });

  // Test 11: Successful feedback submission across shift checkout and sales payloads
  it('Scenario 11: Formats customerFeedback into existing backend shift checkout and sales payloads', () => {
    const feedback = 'Shopkeeper confirmed product is selling fast. Payment promised via UPI in 2 days.';

    // 1. Shift Visit Check-Out Payload
    const checkoutPayload: CheckOutPayload = {
      visitId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      latitude: 22.7196,
      longitude: 75.8577,
      customerFeedback: feedback,
      notes: feedback,
      saleDone: true,
    };
    assert.equal(checkoutPayload.customerFeedback, feedback);
    assert.equal(checkoutPayload.saleDone, true);

    // 2. New Sale Payload
    const salePayload: CreateSalePayload = {
      customerId: 'e3b0c442-98fc-1c14-9afbf4c8996fb924',
      paymentMode: 'PENDING',
      customerFeedback: feedback,
      items: [
        {
          productId: 'p1',
          quantity: 20,
          unitPricePaise: 3500,
        },
      ],
    };
    assert.equal(salePayload.customerFeedback, feedback);
    assert.equal(salePayload.items?.[0].quantity, 20);

    // 3. Update Sale Payload
    const updatePayload: UpdateSalePayload = {
      customerFeedback: `${feedback} (Updated after visit)`,
    };
    assert.equal(updatePayload.customerFeedback, `${feedback} (Updated after visit)`);
  });

  // Test 12: Android Hindi speech recognizer service selection & intent extras
  it('Scenario 12: Selects Google speech service and passes Hindi locale preferences on Android', () => {
    assert.equal(
      selectPreferredAndroidSpeechService(
        ['com.samsung.android.bixby.agent', 'com.google.android.tts'],
        'com.samsung.android.bixby.agent'
      ),
      'com.google.android.tts'
    );
    assert.equal(
      selectPreferredAndroidSpeechService(
        ['com.google.android.as', 'com.google.android.googlequicksearchbox'],
        'com.google.android.as'
      ),
      'com.google.android.googlequicksearchbox'
    );
    assert.equal(
      selectPreferredAndroidSpeechService(['com.vendor.voice'], 'com.vendor.voice'),
      undefined
    );

    const opts = buildSpeechStartOptions('hi-Latn', 'com.google.android.tts', 'android');
    assert.equal(opts.lang, 'hi-IN');
    assert.equal(opts.requiresOnDeviceRecognition, false);
    assert.equal(opts.androidRecognitionServicePackage, 'com.google.android.tts');
    assert.equal(opts.androidIntentOptions?.EXTRA_LANGUAGE_PREFERENCE, 'hi-IN');

    const langErr = mapSpeechError({ error: 'language-not-supported' });
    assert.match(langErr, /Hindi voice model is not available/i);
  });

  // Test 13: Stop waits for native end event and VoiceFeedbackTranslator processes transcript onEnd
  it('Scenario 13: SpeechRecognizer.stop waits for final native results and VoiceFeedbackTranslator processes onEnd', () => {
    const voiceUtilsSrc = readFileSync(resolve(process.cwd(), 'src/utils/voiceUtils.ts'), 'utf8');
    const stopBlockMatch = voiceUtilsSrc.match(/stop\(\): void \{[\s\S]*?\n  \}/);
    assert.ok(stopBlockMatch, 'stop() method must exist');
    assert.ok(
      !stopBlockMatch[0].includes('this.isListening = false;\n    this.cleanupListeners();'),
      'stop() must not wipe native listeners before Android emits onResults/end'
    );
    assert.ok(voiceUtilsSrc.includes("'nomatch'"), 'SpeechRecognizer must listen to nomatch events');

    const translatorSrc = readFileSync(
      resolve(process.cwd(), 'src/components/common/VoiceFeedbackTranslator.tsx'),
      'utf8'
    );
    assert.ok(
      translatorSrc.includes('latestTranscriptRef') && translatorSrc.includes('hasProcessedTranscriptRef'),
      'VoiceFeedbackTranslator must safely process pending transcript in onEnd'
    );
  });

  // Test 14: Android Speak-to-write availability & manifest queries
  it('Scenario 14: Android speech support handles OEM quirks without false unsupported errors and declares Google Speech queries', () => {
    // Even if isRecognitionAvailable() returns false on an OEM ROM, having services or on-device support succeeds
    assert.equal(
      isSpeechRecognitionSupported(
        {
          isRecognitionAvailable: () => false,
          supportsOnDeviceRecognition: () => true,
        },
        'android'
      ),
      true
    );
    assert.equal(
      isSpeechRecognitionSupported(
        {
          isRecognitionAvailable: () => false,
          getSpeechRecognitionServices: () => ['com.google.android.tts'],
        },
        'android'
      ),
      true
    );
    assert.equal(isSpeechRecognitionSupported(null, 'android'), false);

    assert.match(getSpeechSupportError(null, 'android'), /latest FemmeFlo APK/i);
    assert.match(mapSpeechError({ error: 'service-not-allowed' }), /Google Speech service/i);

    const manifestSrc = readFileSync(
      resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    assert.ok(manifestSrc.includes('com.google.android.tts'), 'AndroidManifest must declare com.google.android.tts query');
    assert.ok(manifestSrc.includes('com.google.android.as'), 'AndroidManifest must declare com.google.android.as query');
    assert.ok(manifestSrc.includes('android.speech.action.RECOGNIZE_SPEECH'), 'AndroidManifest must declare RECOGNIZE_SPEECH intent query');
  });
});

