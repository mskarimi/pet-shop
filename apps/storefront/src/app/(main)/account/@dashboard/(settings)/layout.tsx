import React from "react"
import AccountNav from "@modules/account/components/account-nav"

interface AccountLayoutProps {
  children: React.ReactNode
}
function SettingLayout({ children }: AccountLayoutProps) {
  return (
    <>
      <div className={"w-full small:w-auto small:min-w-72"}>
        <AccountNav />
      </div>
      <div className="min-w-0 flex-1 min-h-[40dvh]">{children}</div>
    </>
  )
}

export default SettingLayout
