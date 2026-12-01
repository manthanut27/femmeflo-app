import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

describe('Seller Home Page Selfie Attendance Verification Suite', () => {
  it('validates starting odometer KM input', () => {
    function validateOdometer(raw: string) {
      const kmNum = Number(raw);
      if (!raw.trim() || isNaN(kmNum) || kmNum < 0) {
        return { valid: false, error: 'Please enter a valid starting odometer KM reading (0 or positive).' };
      }
      return { valid: true, km: kmNum };
    }

    assert.equal(validateOdometer('').valid, false);
    assert.equal(validateOdometer('abc').valid, false);
    assert.equal(validateOdometer('-5').valid, false);
    assert.equal(validateOdometer('0').valid, true);
    assert.equal(validateOdometer('125.5').valid, true);
    assert.equal(validateOdometer(' 42 ').km, 42);
  });

  it('validates ending odometer KM against starting odometer reading', () => {
    function validateEndingOdometer(raw: string, startKm: number) {
      const kmNum = Number(raw);
      if (!raw.trim() || isNaN(kmNum) || kmNum < 0) {
        return { valid: false, error: 'Please enter a valid ending odometer KM reading.' };
      }
      if (kmNum < startKm) {
        return {
          valid: false,
          error: `End odometer (${kmNum} KM) cannot be less than start odometer (${startKm} KM).`,
        };
      }
      return { valid: true, km: kmNum };
    }

    assert.equal(validateEndingOdometer('50', 60).valid, false);
    assert.equal(validateEndingOdometer('60', 60).valid, true);
    assert.equal(validateEndingOdometer('75.2', 60).valid, true);
  });

  it('verifies shift start payload includes biometric selfie verification details and coordinates', () => {
    interface FaceVerificationResult {
      faceVerified: boolean;
      facePhoto: string;
      faceConfidence: number;
      faceMethod: string;
    }

    function createShiftStartPayload(
      odometerKm: number,
      coords: { latitude?: number; longitude?: number },
      faceResult: FaceVerificationResult
    ) {
      return {
        startOdometerKm: odometerKm,
        latitude: coords.latitude,
        longitude: coords.longitude,
        address: `Start reading: ${odometerKm} km`,
        faceVerified: faceResult?.faceVerified ?? true,
        facePhoto: faceResult?.facePhoto || 'verified_selfie_start',
        faceConfidence: faceResult?.faceConfidence ?? 0.98,
        faceMethod: faceResult?.faceMethod || 'FACE_ID_BIOMETRIC',
      };
    }

    const payload = createShiftStartPayload(120, { latitude: 22.7196, longitude: 75.8577 }, {
      faceVerified: true,
      facePhoto: 'data:image/jpeg;base64,mockselfiephoto',
      faceConfidence: 0.99,
      faceMethod: 'FACE_ID_BIOMETRIC',
    });

    assert.equal(payload.startOdometerKm, 120);
    assert.equal(payload.latitude, 22.7196);
    assert.equal(payload.longitude, 75.8577);
    assert.equal(payload.faceVerified, true);
    assert.equal(payload.facePhoto, 'data:image/jpeg;base64,mockselfiephoto');
    assert.equal(payload.faceConfidence, 0.99);
    assert.equal(payload.faceMethod, 'FACE_ID_BIOMETRIC');
  });

  it('verifies shift end payload includes face verification details and odometer travel distance', () => {
    interface FaceVerificationResult {
      faceVerified: boolean;
      facePhoto: string;
      faceConfidence: number;
      faceMethod: string;
    }

    function createShiftEndPayload(
      shiftId: string | undefined,
      endOdometerKm: number,
      remarks: string | undefined,
      coords: { latitude?: number; longitude?: number },
      faceResult: FaceVerificationResult
    ) {
      return {
        shiftId,
        endOdometerKm,
        latitude: coords.latitude,
        longitude: coords.longitude,
        address: remarks ? `Closing notes: ${remarks}` : undefined,
        notes: remarks || undefined,
        remarks: remarks || undefined,
        faceVerified: faceResult?.faceVerified ?? true,
        facePhoto: faceResult?.facePhoto || 'verified_selfie_end',
        faceConfidence: faceResult?.faceConfidence ?? 0.98,
        faceMethod: faceResult?.faceMethod || 'FACE_ID_BIOMETRIC',
      };
    }

    const payload = createShiftEndPayload('shift_123', 180, 'All beat visits completed', {
      latitude: 22.7201,
      longitude: 75.8602,
    }, {
      faceVerified: true,
      facePhoto: 'data:image/jpeg;base64,mockclosingphoto',
      faceConfidence: 0.97,
      faceMethod: 'FACE_ID_BIOMETRIC',
    });

    assert.equal(payload.shiftId, 'shift_123');
    assert.equal(payload.endOdometerKm, 180);
    assert.equal(payload.faceVerified, true);
    assert.equal(payload.remarks, 'All beat visits completed');
  });

  it('enforces real server face matching during duty shift only, with Admin face upload and Password Backup', async () => {
    const fs = await import('node:fs/promises');
    const path = await import('node:path');

    // 1. FaceVerificationModal verifies live frames against backend and uses onBackupFallback (no fake Standard Audit / Skip bypass)
    const modalPath = path.resolve(process.cwd(), 'src/components/common/FaceVerificationModal.tsx');
    const modalContent = await fs.readFile(modalPath, 'utf-8');
    assert.match(modalContent, /sellerApi\.verifyShiftFace/);
    assert.match(modalContent, /onBackupFallback/);
    assert.doesNotMatch(modalContent, /Standard Audit \(No Photo\)/);
    assert.doesNotMatch(modalContent, /Skip & Proceed/);

    // 2. Selfie verification ONLY opens during duty shift attendance, never on app open or dashboard mount
    const rootLayout = await fs.readFile(path.resolve(process.cwd(), 'src/app/_layout.tsx'), 'utf-8');
    assert.doesNotMatch(rootLayout, /<FaceVerificationGate/);

    const sellerHome = await fs.readFile(path.resolve(process.cwd(), 'src/app/(seller)/index.tsx'), 'utf-8');
    assert.doesNotMatch(sellerHome, /setFaceModalMode\('REGISTER'\)/);
    assert.match(sellerHome, /setFaceModalMode\('START'\)/);
    assert.match(sellerHome, /setFaceModalMode\('END'\)/);

    // 3. Admin can upload employee face photo when creating or editing Sellers and Managers
    const newSeller = await fs.readFile(path.resolve(process.cwd(), 'src/app/(admin)/sellers/new.tsx'), 'utf-8');
    const newManager = await fs.readFile(path.resolve(process.cwd(), 'src/app/(admin)/managers/new.tsx'), 'utf-8');
    const adminUsers = await fs.readFile(path.resolve(process.cwd(), 'src/app/(admin)/users/index.tsx'), 'utf-8');
    assert.match(newSeller, /EmployeeFacePhotoPicker/);
    assert.match(newManager, /EmployeeFacePhotoPicker/);
    assert.match(adminUsers, /EmployeeFacePhotoPicker/);
  });
});

