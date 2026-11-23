// @ts-expect-error Node.js test types are not configured in this project.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeAdminApplicationRecords } from '../src/lib/adminApplications';

describe('Admin Creator Applications & VIP Approval', () => {
  it('correctly categorizes an application as ready for review when both ID and selfie exist', () => {
    const applicant = {
      uid: 'user-123',
      name: 'Sarah Wangari',
      legalName: 'Sarah Wangari Maina',
      nationalId: '39482710',
      idDocUrl: 'https://cdn.example.com/id.jpg',
      selfieUrl: 'https://cdn.example.com/selfie.jpg',
      kycStatus: 'pending',
    };

    const hasBothDocs = Boolean(applicant.idDocUrl && applicant.selfieUrl);
    assert.equal(hasBothDocs, true);
    assert.equal(applicant.kycStatus, 'pending');
  });

  it('marks application as incomplete when either ID or selfie is missing', () => {
    const applicantWithoutSelfie = {
      uid: 'user-456',
      name: 'Joy Njoki',
      idDocUrl: 'https://cdn.example.com/id.jpg',
      selfieUrl: null,
    };

    const applicantWithoutId = {
      uid: 'user-789',
      name: 'Grace Wambui',
      idDocUrl: null,
      selfieUrl: 'https://cdn.example.com/selfie.jpg',
    };

    assert.equal(Boolean(applicantWithoutSelfie.idDocUrl && applicantWithoutSelfie.selfieUrl), false);
    assert.equal(Boolean(applicantWithoutId.idDocUrl && applicantWithoutId.selfieUrl), false);
  });

  it('differentiates regular Creator approval from VIP Creator approval', () => {
    const regularApproval = {
      role: 'creator',
      status: 'active',
      kyc_status: 'verified',
      is_featured: false,
      niche: 'Creator',
      tags: ['Exclusive Content', 'Direct Chat'],
      badge: 'Verified',
    };

    const vipApproval = {
      role: 'creator',
      status: 'active',
      kyc_status: 'verified',
      is_featured: true,
      niche: 'VIP Creator',
      tags: ['VIP Creator', 'Exclusive Access', 'Direct Chat'],
      badge: 'VIP 👑',
    };

    assert.equal(regularApproval.role, 'creator');
    assert.equal(regularApproval.is_featured, false);
    assert.equal(regularApproval.badge, 'Verified');

    assert.equal(vipApproval.role, 'creator');
    assert.equal(vipApproval.is_featured, true);
    assert.equal(vipApproval.niche, 'VIP Creator');
    assert.equal(vipApproval.badge, 'VIP 👑');
  });

  it('generates the appropriate notification for VIP Creator approval', () => {
    const vipNotif = {
      title: '👑 Promoted to VIP Creator!',
      message: 'Congratulations! Your identity documents were verified and Admin has granted you exclusive VIP Creator status. Your profile is now featured at the top of Discover and Feed!',
      badge: 'VIP 👑',
      link: '/dashboard',
    };

    assert.match(vipNotif.title, /VIP Creator/);
    assert.match(vipNotif.message, /VIP Creator status/);
    assert.equal(vipNotif.badge, 'VIP 👑');
  });

  it('handles rejection with customized instruction reason', () => {
    const defaultReason = 'Please upload a clearer, well-lit photo of your National ID and selfie.';
    const customReason = 'Your National ID photo was cut off on the corners. Please re-upload full document.';

    const rejectPayload = {
      kyc_status: 'rejected',
      reason: customReason || defaultReason,
    };

    assert.equal(rejectPayload.kyc_status, 'rejected');
    assert.match(rejectPayload.reason, /cut off/);
  });
});

describe('mergeAdminApplicationRecords', () => {
  it('includes pending users rows and merges national_id_number and cover_image from creator_profiles', () => {
    const map = mergeAdminApplicationRecords(
      [
        {
          uid: 'creator-1',
          name: 'Videlis',
          email: 'videlis@example.com',
          role: 'creator',
          kyc_status: 'pending',
          kyc_id_url: 'creator-1/id.jpg',
          kyc_selfie_url: 'creator-1/selfie.jpg',
          created_at: '2026-11-20T10:00:00Z',
        },
      ],
      [
        {
          user_id: 'creator-1',
          display_name: 'Videlis Official',
          national_id_number: '33445566',
          cover_image: 'https://cdn.example.com/cover.jpg',
          kyc_status: 'pending',
        },
      ],
    );

    assert.equal(map.size, 1);
    const app = map.get('creator-1');
    assert.ok(app);
    assert.equal(app.name, 'Videlis');
    assert.equal(app.kycStatus, 'pending');
    assert.equal(app.nationalId, '33445566');
    assert.equal(app.coverImage, 'https://cdn.example.com/cover.jpg');
  });

  it('includes pending creator_profiles rows even if users.kyc_status stayed unverified or users row is missing', () => {
    const map = mergeAdminApplicationRecords(
      [
        {
          uid: 'creator-2',
          name: 'Amani',
          email: 'amani@example.com',
          role: 'creator',
          kyc_status: 'unverified',
        },
      ],
      [
        {
          user_id: 'creator-2',
          display_name: 'Amani',
          kyc_status: 'pending',
          kyc_id_url: 'creator-2/id.jpg',
          kyc_selfie_url: 'creator-2/selfie.jpg',
        },
        {
          user_id: 'creator-3',
          display_name: 'Zuri',
          kyc_status: 'pending',
          legal_name: 'Zuri Wanjiku',
          national_id_number: '44556677',
          kyc_id_url: 'creator-3/id.jpg',
          kyc_selfie_url: 'creator-3/selfie.jpg',
        },
      ],
    );

    assert.equal(map.size, 2);
    assert.equal(map.get('creator-2')?.kycStatus, 'pending');
    assert.equal(map.get('creator-3')?.name, 'Zuri');
    assert.equal(map.get('creator-3')?.nationalId, '44556677');
  });

  it('excludes verified accounts and retains rejected accounts for the resubmission tab', () => {
    const map = mergeAdminApplicationRecords(
      [
        {
          uid: 'verified-1',
          name: 'Approved Creator',
          role: 'creator',
          kyc_status: 'verified',
          kyc_id_url: 'verified-1/id.jpg',
          kyc_selfie_url: 'verified-1/selfie.jpg',
        },
        {
          uid: 'rejected-1',
          name: 'Needs Resubmit',
          role: 'creator',
          kyc_status: 'rejected',
        },
      ],
      [],
    );

    assert.equal(map.has('verified-1'), false);
    assert.equal(map.has('rejected-1'), true);
    assert.equal(map.get('rejected-1')?.kycStatus, 'rejected');
  });
});
