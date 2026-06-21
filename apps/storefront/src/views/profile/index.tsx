import { ProfileDetailsSection } from "./sections/profile-details-section"

export function ProfileView() {
  return (
    <main className="w-full" data-testid="profile-page-wrapper">
      <ProfileDetailsSection />
    </main>
  )
}
