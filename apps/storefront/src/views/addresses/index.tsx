import { AddressBookSection } from "@views/addresses/sections"

export function AddressesView() {
  return (
    <main className="w-full" data-testid="addresses-page-wrapper">
      <AddressBookSection />
    </main>
  )
}
