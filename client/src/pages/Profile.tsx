
import { useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { get, patch, post } from '../api'
import { Button, Card, ErrorMessage, Input, Page, Spinner } from '../components/ui'

type ProfileData = {
  user_id: number
  display_name: string
  email: string
  role: string
  mobile_number: string | null
  bio?: string | null
  expertise_summary?: string | null
}

export default function Profile() {
  const { user, refresh } = useAuth()

  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [name, setName] = useState('')
  const [bio, setBio] = useState('')
  const [expertise, setExpertise] = useState('')

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [changingPassword, setChangingPassword] = useState(false)

  const [profileError, setProfileError] = useState<unknown>(null)
  const [passwordError, setPasswordError] = useState<unknown>(null)

  const [profileSuccess, setProfileSuccess] = useState('')
  const [passwordSuccess, setPasswordSuccess] = useState('')

  useEffect(() => {
    async function loadProfile() {
      try {
        const data = await get<{ profile: ProfileData }>('/profile')
        setProfile(data.profile)
        setName(data.profile.display_name)
        setBio(data.profile.bio ?? '')
        setExpertise(data.profile.expertise_summary ?? '')
      } catch (err) {
        setProfileError(err)
      } finally {
        setLoading(false)
      }
    }

    void loadProfile()
  }, [])

  async function saveProfile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setProfileError(null)
    setProfileSuccess('')
    setSaving(true)

    try {
      const body: {
        display_name: string
        bio?: string
        expertise_summary?: string
      } = { display_name: name.trim() }

      if (user?.role === 'mentor') {
        body.bio = bio
        body.expertise_summary = expertise
      }

      const data = await patch<{ profile: ProfileData }>('/profile', body)

      setProfile(data.profile)
      setName(data.profile.display_name)
      setBio(data.profile.bio ?? '')
      setExpertise(data.profile.expertise_summary ?? '')
      setProfileSuccess('Profile updated successfully.')

      await refresh()
    } catch (err) {
      setProfileError(err)
    } finally {
      setSaving(false)
    }
  }

  async function changePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setPasswordError(null)
    setPasswordSuccess('')

    if (newPassword !== confirmPassword) {
      setPasswordError(new Error('New passwords do not match.'))
      return
    }

    setChangingPassword(true)

    try {
      await post('/profile/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
      })

      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')

      setPasswordSuccess(
        'Password changed. You were logged out on other devices.'
      )
    } catch (err) {
      setPasswordError(err)
    } finally {
      setChangingPassword(false)
    }
  }

  if (loading) {
    return (
      <Page title="My Profile">
        <Spinner label="Loading profile..." />
      </Page>
    )
  }

  if (!profile) {
    return (
      <Page title="My Profile">
        <ErrorMessage error={profileError || 'Profile could not be loaded.'} />
      </Page>
    )
  }

  return (
    <Page title="My Profile">
      <div className="space-y-6">
        <Card>
          <h2 className="mb-5 text-lg font-semibold">
            Personal information
          </h2>

          <ErrorMessage error={profileError} />

          {profileSuccess && (
            <p
              role="status"
              className="mb-4 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
            >
              {profileSuccess}
            </p>
          )}

          <div className="mb-5 space-y-3 text-sm">
            <div>
              <p className="font-medium text-muted">Email</p>
              <p>{profile.email}</p>
            </div>

            <div>
              <p className="font-medium text-muted">Role</p>
              <p className="capitalize">{profile.role}</p>
            </div>

            <div>
              <p className="font-medium text-muted">Mobile number</p>
              <p>{profile.mobile_number || 'Not provided'}</p>
            </div>
          </div>

          <form onSubmit={saveProfile}>
            <Input
              label="Display name"
              value={name}
              onChange={e => setName(e.target.value)}
              required
              minLength={2}
              maxLength={50}
            />

            {user?.role === 'mentor' && (
              <>
                <div className="mb-4">
                  <label
                    htmlFor="bio"
                    className="mb-1.5 block text-sm font-medium"
                  >
                    Bio
                  </label>

                  <textarea
                    id="bio"
                    value={bio}
                    onChange={e => setBio(e.target.value)}
                    className="field w-full rounded-xl px-3.5 py-2.5"
                    rows={4}
                  />
                </div>

                <div className="mb-4">
                  <label
                    htmlFor="expertise"
                    className="mb-1.5 block text-sm font-medium"
                  >
                    Areas of expertise
                  </label>

                  <textarea
                    id="expertise"
                    value={expertise}
                    onChange={e => setExpertise(e.target.value)}
                    className="field w-full rounded-xl px-3.5 py-2.5"
                    rows={3}
                  />
                </div>
              </>
            )}

            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Save changes'}
            </Button>
          </form>
        </Card>

        <Card>
          <h2 className="mb-5 text-lg font-semibold">
            Change password
          </h2>

          <ErrorMessage error={passwordError} />

          {passwordSuccess && (
            <p
              role="status"
              className="mb-4 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
            >
              {passwordSuccess}
            </p>
          )}

          <form onSubmit={changePassword}>
            <Input
              label="Current password"
              type="password"
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              required
              autoComplete="current-password"
            />

            <Input
              label="New password"
              type="password"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              required
              autoComplete="new-password"
            />

            <Input
              label="Confirm new password"
              type="password"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              required
              autoComplete="new-password"
            />

            <Button type="submit" disabled={changingPassword}>
              {changingPassword ? 'Changing password...' : 'Change password'}
            </Button>
          </form>
        </Card>
      </div>
    </Page>
  )
}
