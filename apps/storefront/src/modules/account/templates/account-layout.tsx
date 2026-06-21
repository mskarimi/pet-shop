import React from "react"

interface AccountLayoutProps {
  children: React.ReactNode
}

const AccountLayout: React.FC<AccountLayoutProps> = ({ children }) => {
  return (
    <div className="flex-1 small:py-12" data-testid="account-page">
      <div className="flex-1 content-container h-full max-w-7xl mx-auto bg-white flex flex-col">
        <div className="flex flex-col gap-6 small:flex-row small:gap-0">
          {children}
        </div>
      </div>
    </div>
  )
}

export default AccountLayout
