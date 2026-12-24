import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:chat_mesh/chat_mesh.dart' show activeMessagesProvider, ChatMessage, ForgeView, needsYouProvider;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/models.dart';
import '../data/providers.dart';
import 'billing_page.dart';
import 'logs_page.dart';
import 'overview_page.dart';
import 'projects_page.dart';
import 'system_page.dart';
import 'topology/topology_page.dart';
import 'widgets.dart';

typedef _Dest = ({ConsolePage page, IconData icon, IconData selected, String label});

const _destinations = <_Dest>[
  (page: ConsolePage.overview, icon: Icons.space_dashboard_outlined, selected: Icons.space_dashboard, label: 'Overview'),
  (page: ConsolePage.projects, icon: Icons.folder_outlined, selected: Icons.folder, label: 'Projects'),
  (page: ConsolePage.ironforge, icon: Icons.hardware_outlined, selected: Icons.hardware, label: 'Ironforge'),
  (page: ConsolePage.topology, icon: Icons.hub_outlined, selected: Icons.hub, label: 'Topology'),
  (page: ConsolePage.billing, icon: Icons.payments_outlined, selected: Icons.payments, label: 'Billing'),
  (page: ConsolePage.logs, icon: Icons.receipt_long_outlined, selected: Icons.receipt_long, label: 'Logs'),
  (page: ConsolePage.system, icon: Icons.tune_outlined, selected: Icons.tune, label: 'System'),
];

void _openThread(String id) => openInGenie(threadId: id);

/// The Console's frame: a sidebar on wide screens, a bottom bar on phones.
/// Ctrl/⌘+K opens Genie (the chat); Ctrl/⌘+1…7 switch pages.
class Shell extends ConsumerWidget {
  const Shell({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final page = ref.watch(pageProvider);
    final size = MediaQuery.sizeOf(context);
    final wide = size.width >= 900;
    final keyboard = MediaQuery.viewInsetsOf(context).bottom > 0;
    final active = ref.watch(activeMessagesProvider).value ?? const <ChatMessage>[];
    final approvals = (ref.watch(approvalsProvider).value ?? const <Approval>[]).where((a) => a.status == 'pending').length;
    final needs = ref.watch(needsYouProvider).length;
    final badges = {
      ConsolePage.ironforge: needs == 0 ? null : '$needs',
      ConsolePage.system: approvals == 0 ? null : '$approvals',
    };

    void go(ConsolePage p) => ref.read(pageProvider.notifier).go(p);
    final body = IndexedStack(
      index: page.index,
      children: const [OverviewPage(), ProjectsPage(), ForgeView(onOpenThread: _openThread), TopologyPage(), BillingPage(), LogsPage(), SystemPage()],
    );

    return CallbackShortcuts(
      bindings: {
        for (final (i, d) in _destinations.indexed) ...{
          SingleActivator(LogicalKeyboardKey(LogicalKeyboardKey.digit1.keyId + i), control: true): () => go(d.page),
          SingleActivator(LogicalKeyboardKey(LogicalKeyboardKey.digit1.keyId + i), meta: true): () => go(d.page),
        },
        const SingleActivator(LogicalKeyboardKey.keyK, control: true): openInGenie,
        const SingleActivator(LogicalKeyboardKey.keyK, meta: true): openInGenie,
      },
      child: Focus(
        autofocus: true,
        child: Scaffold(
          body: SafeArea(
            bottom: false,
            child: wide
                ? Row(children: [
                    _Sidebar(page: page, badges: badges, onGo: go, running: active.length),
                    Expanded(child: body),
                  ])
                : body,
          ),
          floatingActionButton: wide || keyboard
              ? null
              : FloatingActionButton.small(
                  tooltip: 'Open Genie (chat)',
                  onPressed: openInGenie,
                  child: Badge(isLabelVisible: active.isNotEmpty, label: Text('${active.length}'), child: const Icon(Icons.auto_awesome)),
                ),
          bottomNavigationBar: wide || keyboard
              ? null
              : DecoratedBox(
                  decoration: BoxDecoration(border: Border(top: BorderSide(color: VaColors.border))),
                  child: NavigationBar(
                    selectedIndex: page.index,
                    onDestinationSelected: (i) => go(ConsolePage.values[i]),
                    labelBehavior: size.width < 520
                        ? NavigationDestinationLabelBehavior.onlyShowSelected
                        : NavigationDestinationLabelBehavior.alwaysShow,
                    destinations: [
                      for (final d in _destinations)
                        NavigationDestination(
                          icon: Badge(isLabelVisible: badges[d.page] != null, label: Text(badges[d.page] ?? ''), child: Icon(d.icon)),
                          selectedIcon: Badge(isLabelVisible: badges[d.page] != null, label: Text(badges[d.page] ?? ''), child: Icon(d.selected)),
                          label: d.label,
                        ),
                    ],
                  ),
                ),
        ),
      ),
    );
  }
}

class _Sidebar extends ConsumerWidget {
  const _Sidebar({required this.page, required this.badges, required this.onGo, required this.running});
  final ConsolePage page;

  /// Turns running or queued (shown on the Genie link).
  final int running;
  final Map<ConsolePage, String?> badges;
  final void Function(ConsolePage) onGo;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme;
    final scheme = Theme.of(context).colorScheme;
    final user = ref.watch(authStateProvider).value;
    return Container(
      width: 76,
      decoration: BoxDecoration(color: VaColors.canvas, border: Border(right: BorderSide(color: VaColors.border))),
      child: Column(children: [
        const SizedBox(height: 14),
        Tooltip(
          message: 'Vral Altos Console',
          child: Container(
            width: 38,
            height: 38,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              gradient: const LinearGradient(colors: [VaColors.accent, VaColors.accentPressed], begin: Alignment.topLeft, end: Alignment.bottomRight),
              borderRadius: BorderRadius.circular(11),
            ),
            child: const Text('VA', style: TextStyle(color: VaColors.onAccent, fontWeight: FontWeight.w700, fontSize: 14, letterSpacing: .5)),
          ),
        ),
        const SizedBox(height: 22),
        for (final d in _destinations)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Semantics(
              button: true,
              selected: d.page == page,
              label: '${d.label} Tab',
              excludeSemantics: true,
              child: InkWell(
                onTap: () => onGo(d.page),
                borderRadius: BorderRadius.circular(12),
                child: SizedBox(
                  width: 64,
                  child: Column(children: [
                    AnimatedContainer(
                      duration: const Duration(milliseconds: 160),
                      width: 48,
                      height: 32,
                      decoration: BoxDecoration(
                        color: d.page == page ? scheme.primary.withValues(alpha: .14) : Colors.transparent,
                        borderRadius: BorderRadius.circular(16),
                      ),
                      child: Badge(
                        isLabelVisible: badges[d.page] != null,
                        label: Text(badges[d.page] ?? ''),
                        offset: const Offset(-4, 2),
                        child: Center(
                          child: Icon(d.page == page ? d.selected : d.icon, size: 21, color: d.page == page ? VaColors.accentText : VaColors.muted),
                        ),
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      d.label,
                      style: text.labelSmall?.copyWith(
                        color: d.page == page ? scheme.onSurface : VaColors.muted,
                        fontWeight: d.page == page ? FontWeight.w600 : FontWeight.w500,
                      ),
                    ),
                  ]),
                ),
              ),
            ),
          ),
        const SizedBox(height: 6),
        Tooltip(
          message: 'Chat in Genie (⌘K)${running == 0 ? '' : ' · $running running'}',
          child: Semantics(
            button: true,
            label: 'Open Genie',
            excludeSemantics: true,
            child: InkWell(
              onTap: openInGenie,
              borderRadius: BorderRadius.circular(12),
              child: SizedBox(
                width: 64,
                child: Column(children: [
                  SizedBox(
                    height: 32,
                    child: Badge(
                      isLabelVisible: running > 0,
                      label: Text('$running'),
                      offset: const Offset(-4, 2),
                      child: const Center(child: Icon(Icons.auto_awesome_outlined, size: 21, color: VaColors.muted)),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Row(mainAxisSize: MainAxisSize.min, children: [
                    Text('Genie', style: text.labelSmall),
                    const Icon(Icons.north_east_rounded, size: 11, color: VaColors.faint),
                  ]),
                ]),
              ),
            ),
          ),
        ),
        const Spacer(),
        const PlacementChip(),
        const SizedBox(height: 10),
        PopupMenuButton<String>(
          tooltip: user?.email ?? 'Account',
          onSelected: (v) {
            if (v == 'out') ref.read(firebaseAuthProvider)?.signOut();
          },
          itemBuilder: (_) => [
            PopupMenuItem(enabled: false, child: Text(user?.email ?? '')),
            const PopupMenuItem(value: 'out', child: ListTile(leading: Icon(Icons.logout), title: Text('Sign out'), dense: true)),
          ],
          child: Padding(
            padding: const EdgeInsets.all(8),
            child: CircleAvatar(
              radius: 16,
              backgroundColor: VaColors.sunken,
              foregroundImage: user?.photoURL == null ? null : NetworkImage(user!.photoURL!),
              child: Text((user?.email ?? '?')[0].toUpperCase(), style: text.labelLarge),
            ),
          ),
        ),
        const SizedBox(height: 12),
      ]),
    );
  }
}
