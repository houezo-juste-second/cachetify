"use client";

import { useEffect, useState } from "react";
import { FEATURES } from "@/lib/features";
import {
  LayoutDashboard,
  FileText,
  LayoutTemplate,
  Settings,
  ChevronRight,
  ChevronLeft,
  BarChart3,
  UserCog,
  Shield,
  ShieldCheck,
  Gavel,
  LogOut,
  Menu,
} from "lucide-react";
import { Avatar, AvatarFallback } from "../ui/avatar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSidebar } from "@/contexts/sidebar-context";
import { useAuthStore } from "@/hooks/useAuth";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useLogout } from "@/hooks/useLogout";
import { NotificationBell } from "./notification-bell";
import { cn } from "../ui/utils";
import { getDisplayName } from "@/lib/utils/displayName";
import { roleLabel as getRoleLabel } from "@/lib/user-roles";
import { SealMark } from "./seal-mark";
import { IdentityVerificationModal } from "@/components/kyc/identity-verification-modal";

export function AppSidebar() {
  const pathname = usePathname();
  const { isCollapsed: isCollapsedDesktop, toggleSidebar, isMobileOpen, openMobileSidebar, closeMobileSidebar } = useSidebar();
  const isMobile = useIsMobile();
  // Le mode "réduit" (icônes seules) n'a de sens que pour le rail du bureau : le tiroir mobile
  // fait toujours w-64 et doit afficher ses libellés, même si la barre a été réduite en grand
  // écran avant que la fenêtre ne passe sous md.
  const isCollapsed = isCollapsedDesktop && !isMobile;
  const { user } = useAuthStore();
  const { logout } = useLogout();
  const isAdmin = user?.role === "ADMIN";
  const isVerified = user?.kycStatus === "VERIFIED";
  const [showVerifyModal, setShowVerifyModal] = useState(false);

  // Tiroir mobile ouvert : la page derrière ne doit pas défiler sous le doigt à sa place.
  useEffect(() => {
    if (!isMobile || !isMobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [isMobile, isMobileOpen]);

  const userInitial = user?.email?.[0]?.toUpperCase() ?? "U";
  const userLabel = user ? getDisplayName(user) : "Mon compte";
  const roleLabel = getRoleLabel(user?.role);

  // Menu items pour utilisateurs normaux
  const userMenuItems = [
    { id: "dashboard", label: "Tableau de bord", icon: LayoutDashboard, href: "/dashboard" },
    { id: "contracts", label: "Mes contrats", icon: FileText, href: "/contracts" },
    { id: "templates", label: "Modèles", icon: LayoutTemplate, href: "/templates" },
    { id: "settings", label: "Paramètres", icon: Settings, href: "/settings" },
  ];

  // Menu items admin (TODO: afficher seulement si user.role === 'admin')
  // "Litiges" n'existe que pour arbitrer des séquestres bloqués — masqué avec FEATURES.escrow
  // (la page /admin/incidents reste joignable directement pour consulter l'historique, non
  // supprimée, juste retirée du menu).
  const adminMenuItems = [
    { id: "admin-users", label: "Gestion utilisateurs", icon: UserCog, href: "/admin/users" },
    { id: "admin-contracts", label: "Tous les contrats", icon: FileText, href: "/admin/contracts" },
    ...(FEATURES.escrow ? [{ id: "admin-incidents", label: "Litiges", icon: Gavel, href: "/admin/incidents" }] : []),
    { id: "admin-analytics", label: "Analytics", icon: BarChart3, href: "/admin/analytics" },
    { id: "admin-system", label: "Système", icon: Shield, href: "/admin/system" },
  ];

  const renderMenuItem = (item: typeof userMenuItems[0]) => {
    const Icon = item.icon;
    const isActive = pathname.startsWith(item.href);

    const content = (
      <Link
        href={item.href}
        onClick={closeMobileSidebar}
        className={cn(
          "w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors",
          isActive
            ? 'bg-[#FFC107] text-[#212121]'
            : 'text-foreground hover:bg-muted',
          isCollapsed && "justify-center px-2"
        )}
      >
        <Icon className="w-5 h-5 flex-shrink-0" />
        {!isCollapsed && (
          <>
            <span className="flex-1 text-left">{item.label}</span>
            {isActive && <ChevronRight className="w-4 h-4" />}
          </>
        )}
      </Link>
    );

    if (isCollapsed) {
      return (
        <TooltipProvider key={item.id} delayDuration={0}>
          <Tooltip>
            <TooltipTrigger asChild>
              {content}
            </TooltipTrigger>
            <TooltipContent side="right">
              <p>{item.label}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      );
    }

    return <div key={item.id}>{content}</div>;
  };

  return (
    <>
      {/* Barre supérieure mobile : la barre latérale est hors écran sous md (voir le
          -translate-x-full plus bas), ce bouton est donc le seul moyen de la rouvrir. Une
          vraie barre (et non plus un bouton flottant) : le bouton flottant recouvrait le coin
          supérieur droit de chaque page (titres, sous-titres, cartes). ProtectedRoute réserve
          sa hauteur (pt-14) au-dessus du contenu. */}
      <header className="md:hidden fixed top-0 inset-x-0 z-30 h-14 px-4 flex items-center justify-between bg-card border-b border-border">
        <Link href="/dashboard" className="flex items-center gap-2">
          <SealMark className="w-7 h-7 shrink-0" />
          <span className="text-lg font-bold tracking-tight text-[#FFC107]">Cachetify</span>
        </Link>
        <button
          type="button"
          onClick={openMobileSidebar}
          aria-label="Ouvrir le menu"
          className="w-10 h-10 rounded-full border border-border flex items-center justify-center text-foreground hover:border-[#FFC107] transition-colors"
        >
          <Menu className="w-5 h-5" />
        </button>
      </header>

      {/* Backdrop — mobile only, only while the drawer is open; tap it to close. */}
      {isMobileOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/50"
          onClick={closeMobileSidebar}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          // h-[100dvh] plutôt que h-screen : sur mobile, 100vh inclut la barre d'adresse du
          // navigateur, ce qui poussait le bas du tiroir (notifications, compte) hors de l'écran.
          "bg-card border-r border-border h-[100dvh] flex flex-col fixed left-0 top-0 z-50 transition-transform duration-300 md:translate-x-0 md:transition-[width] md:duration-300",
          isMobileOpen ? "translate-x-0" : "-translate-x-full",
          isCollapsed ? "w-64 md:w-20" : "w-64"
        )}
      >
      {/* Logo */}
      <div className="p-6 flex items-center">
        {!isCollapsed ? (
          // Lockup: mark precedes the wordmark, sized up from the collapsed state's 8×8
          // (32px) to 10×10 (40px) so it reads as clearly the senior element next to the
          // text rather than matching it 1:1. Can't apply that same larger size to the
          // collapsed icon below — the collapsed rail is a fixed 80px (w-20) with 24px
          // padding on each side (p-6), leaving exactly 32px of content width; anything
          // past 32px would overflow that fixed-width rail. font-size/weight on the text
          // were previously unset — Tailwind's preflight makes an unstyled <h2> inherit the
          // body's normal 16px/400 (this project defines no heading scale in globals.css),
          // so it rendered as plain body text, not a logotype.
          <Link href="/" className="flex items-center gap-3">
            <SealMark className="w-10 h-10 shrink-0" />
            <h2 className="text-2xl font-bold tracking-tight leading-none text-[#FFC107]">Cachetify</h2>
          </Link>
        ) : (
          <Link href="/" className="mx-auto">
            <SealMark className="w-8 h-8" />
          </Link>
        )}
      </div>

      {/* Separator between the brand and the menu, framed by "<" and ">" — mt-2 gives the
          logo lockup a bit more breathing room above it than the bare pb-4 on its own did. */}
      <div className="relative px-4 pb-4 mt-2 flex items-center gap-2 text-border">
        <ChevronLeft className="w-3 h-3 shrink-0 opacity-50" />
        <div className="flex-1 h-px bg-border" />
        <ChevronRight className="w-3 h-3 shrink-0 opacity-50" />

        {/* Edge toggle handle — sits right on the sidebar's border, level with this separator.
            Bureau uniquement (hidden md:flex) : il dépasse de 12px du bord du panneau, donc sur
            mobile il restait visible en bord d'écran même tiroir fermé, et réduire le tiroir
            mobile n'a de toute façon aucun sens. */}
        <TooltipProvider delayDuration={300}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label={isCollapsed ? "Développer la barre latérale" : "Réduire la barre latérale"}
                className="rounded-full border border-border bg-card shadow-md hidden md:flex items-center justify-center text-muted-foreground hover:text-foreground hover:border-[#FFC107] transition-colors"
                style={{ position: "absolute", top: "50%", right: "-12px", transform: "translateY(-50%)", zIndex: 20, width: "24px", height: "24px" }}
              >
                {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">
              <p>{isCollapsed ? "Développer" : "Réduire"}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
        {/* User Menu Items */}
        {userMenuItems.map(renderMenuItem)}

        {/* Admin Section — only rendered for admins; this is a UX convenience only,
            the actual access control lives server-side (see AdminGuard + backend middleware). */}
        {isAdmin && (
          <div className="pt-4 mt-4 border-t border-border">
            {!isCollapsed && (
              <p className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">
                Administration
              </p>
            )}
            {adminMenuItems.map(renderMenuItem)}
          </div>
        )}
      </nav>

      {/* Notifications */}
      <div className="px-4 pt-2 border-t border-border">
        <NotificationBell collapsed={isCollapsed} />
      </div>

      {/* User */}
      <div className="p-4">
        <DropdownMenu>
          {isCollapsed ? (
            <TooltipProvider delayDuration={0}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Menu du compte"
                      className="w-full flex items-center justify-center cursor-pointer"
                    >
                      <div className="relative">
                        <Avatar className="w-8 h-8">
                          <AvatarFallback className="bg-[#FFC107] text-[#212121]">{userInitial}</AvatarFallback>
                        </Avatar>
                        {/* Permanent, non-intrusive indicator — reachable from every page
                            regardless of which one the user happens to be on, unlike a
                            one-off dashboard card or a modal. Amber dot (attention, not
                            alarm) when unverified; a small check once verified doubles as a
                            quiet trust marker for the account itself. */}
                        {isVerified ? (
                          <ShieldCheck className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 text-emerald-500 bg-background rounded-full" />
                        ) : (
                          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-500 border-2 border-background" />
                        )}
                      </div>
                    </button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="right">
                  <p>{userLabel}</p>
                  <p className="text-xs text-muted-foreground">{roleLabel}</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          ) : (
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Menu du compte"
                className="w-full flex items-center gap-3 px-4 py-3 rounded-lg hover:bg-muted cursor-pointer transition-colors text-left"
              >
                <div className="relative shrink-0">
                  <Avatar className="w-8 h-8">
                    <AvatarFallback className="bg-[#FFC107] text-[#212121]">{userInitial}</AvatarFallback>
                  </Avatar>
                  {isVerified ? (
                    <ShieldCheck className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 text-emerald-500 bg-background rounded-full" />
                  ) : (
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-500 border-2 border-background" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm truncate">{userLabel}</p>
                  <p className="text-xs text-muted-foreground truncate">{roleLabel}</p>
                </div>
              </button>
            </DropdownMenuTrigger>
          )}
          {/* Sur mobile, le tiroir occupe déjà presque toute la largeur : le menu s'ouvre au-dessus
              du bouton plutôt qu'à sa droite, où il n'a pas la place. */}
          <DropdownMenuContent align="end" side={isMobile ? "top" : "right"} className="w-56">
            <DropdownMenuLabel className="truncate">{user?.email ?? "Mon compte"}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {!isVerified && (
              <DropdownMenuItem
                onClick={() => setShowVerifyModal(true)}
                className="cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 mr-2 text-amber-500" />
                Vérifier mon identité
              </DropdownMenuItem>
            )}
            {/* "Paramètres" removed from here — it pointed at the exact same /settings page
                already one click away in the persistent sidebar nav above, permanently
                visible on every screen. Duplicating it in this transient dropdown added
                nothing: the dropdown's own job is account-scoped actions that AREN'T
                already in the main nav (identity confirmation, sign out). */}
            <DropdownMenuItem
              onClick={() => { void logout(); }}
              className="cursor-pointer text-destructive focus:text-destructive"
            >
              <LogOut className="w-4 h-4 mr-2" />
              Se déconnecter
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

        <IdentityVerificationModal open={showVerifyModal} onClose={() => setShowVerifyModal(false)} />
      </aside>
    </>
  );
}
