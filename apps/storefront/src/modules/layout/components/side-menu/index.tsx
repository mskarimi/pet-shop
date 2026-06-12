"use client"

import { Popover, PopoverPanel, Transition } from "@headlessui/react"
import i18n from "@lib/i18n"
import type { StoreProductCategory } from "@lib/data/categories"
import { XMark } from "@medusajs/icons"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Text } from "@modules/common/components/ui"
import { Fragment } from "react"

const SideMenuItems = [
  { label: i18n.t("navigation.home"), href: "/", testId: "home-link" },
  {
    label: i18n.t("navigation.categories"),
    href: "/categories",
    testId: "categories-link",
  },
  {
    label: i18n.t("navigation.account"),
    href: "/account",
    testId: "account-link",
  },
  { label: i18n.t("navigation.cart"), href: "/cart", testId: "cart-link" },
]

const SideMenu = ({
  categories = [],
}: {
  categories?: StoreProductCategory[]
}) => {
  return (
    <div className="h-full">
      <div className="flex items-center h-full">
        <Popover className="h-full flex">
          {({ open, close }) => (
            <>
              <div className="relative flex h-full">
                <Popover.Button
                  data-testid="nav-menu-button"
                  className="relative h-full flex items-center transition-all ease-out duration-200 focus:outline-none hover:text-ui-fg-base"
                >
                  {i18n.t("navigation.menu")}
                </Popover.Button>
              </div>

              {open && (
                <div
                  className="fixed inset-0 z-[50] bg-black/0 pointer-events-auto"
                  onClick={close}
                  data-testid="side-menu-backdrop"
                />
              )}

              <Transition
                show={open}
                as={Fragment}
                enter="transition ease-out duration-150"
                enterFrom="opacity-0"
                enterTo="opacity-100 backdrop-blur-2xl"
                leave="transition ease-in duration-150"
                leaveFrom="opacity-100 backdrop-blur-2xl"
                leaveTo="opacity-0"
              >
                <PopoverPanel className="flex flex-col absolute w-full pr-4 sm:pr-0 sm:w-1/3 2xl:w-1/4 sm:min-w-min h-[calc(100vh-1rem)] z-[51] inset-x-0 text-sm text-ui-fg-on-color m-2 backdrop-blur-2xl">
                  <div
                    data-testid="nav-menu-popup"
                    className="flex flex-col h-full bg-[rgba(3,7,18,0.5)] rounded-rounded justify-between p-6"
                  >
                    <div className="flex justify-end" id="xmark">
                      <button
                        data-testid="close-menu-button"
                        onClick={close}
                        aria-label={i18n.t("common.close")}
                      >
                        <XMark />
                      </button>
                    </div>
                    <div className="flex flex-col gap-8 items-start justify-start">
                      <ul className="flex flex-col gap-6 items-start justify-start">
                        {SideMenuItems.map((item) => {
                          return (
                            <li key={item.href}>
                              <LocalizedClientLink
                                href={item.href}
                                className="text-3xl leading-10 hover:text-ui-fg-disabled"
                                onClick={close}
                                data-testid={item.testId}
                              >
                                {item.label}
                              </LocalizedClientLink>
                            </li>
                          )
                        })}
                      </ul>

                      {categories.length > 0 && (
                        <nav
                          aria-label={i18n.t("footer.categories")}
                          className="w-full"
                        >
                          <p className="mb-3 txt-compact-small text-ui-fg-on-color/70">
                            {i18n.t("footer.categories")}
                          </p>
                          <ul className="flex flex-col gap-3 items-start justify-start">
                            {categories.map((category) => (
                              <li key={category.id}>
                                <LocalizedClientLink
                                  href={`/categories/${category.handle}`}
                                  className="text-xl leading-8 hover:text-ui-fg-disabled"
                                  onClick={close}
                                  data-testid="side-menu-category-link"
                                >
                                  {category.name}
                                </LocalizedClientLink>
                              </li>
                            ))}
                          </ul>
                        </nav>
                      )}
                    </div>
                    <Text className="flex justify-between txt-compact-small">
                      {i18n.t("footer.copyright", {
                        year: new Date().getFullYear(),
                      })}
                    </Text>
                  </div>
                </PopoverPanel>
              </Transition>
            </>
          )}
        </Popover>
      </div>
    </div>
  )
}

export default SideMenu
