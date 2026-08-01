import SwiftUI

struct SettingsView: View {
    @State private var viewModel = SettingsViewModel()
    @Environment(AppearanceManager.self) private var appearance

    var body: some View {
        NavigationStack {
            List {
                accountSection
                appearanceSection
                taskCompletionSection
                groupsSection
                aboutSection
                dangerSection
            }
            .scrollContentBackground(.hidden)
            .background(FocusColor.bgApp.ignoresSafeArea())
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(FocusColor.bgApp, for: .navigationBar)
            .onAppear {
                viewModel.loadSettings()
            }
            .alert(
                "Sign Out",
                isPresented: $viewModel.showSignOutConfirmation
            ) {
                Button("Cancel", role: .cancel) {}
                Button("Sign Out", role: .destructive) {
                    Task { await viewModel.signOut() }
                }
            } message: {
                Text("Are you sure you want to sign out?")
            }
            .alert(
                "Delete Group",
                isPresented: $viewModel.showDeleteGroupConfirmation
            ) {
                Button("Cancel", role: .cancel) {
                    viewModel.pendingDeleteGroupId = nil
                }
                Button("Delete", role: .destructive) {
                    Task { await viewModel.confirmDeleteGroup() }
                }
            } message: {
                if viewModel.pendingDeleteGroupTaskCount > 0 {
                    if viewModel.pendingDeleteGroupLogCount > 0 {
                        Text("This permanently deletes \(viewModel.pendingDeleteGroupTaskCount) task(s) and \(viewModel.pendingDeleteGroupLogCount) voice log entr\(viewModel.pendingDeleteGroupLogCount == 1 ? "y" : "ies"). This cannot be undone.")
                    } else {
                        Text("This permanently deletes \(viewModel.pendingDeleteGroupTaskCount) task(s). This cannot be undone.")
                    }
                } else {
                    Text("This group is empty. It will be permanently deleted.")
                }
            }
            .alert(
                "Delete Account",
                isPresented: $viewModel.showDeleteAccountConfirmation
            ) {
                TextField("Type DELETE", text: $viewModel.deleteAccountConfirmationText)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                Button("Cancel", role: .cancel) {
                    viewModel.deleteAccountConfirmationText = ""
                }
                Button("Delete Account", role: .destructive) {
                    Task { await viewModel.deleteAccount() }
                }
                .disabled(!viewModel.canConfirmAccountDeletion)
            } message: {
                Text("This permanently deletes your account, tasks, sub-steps and voice log entries. This cannot be undone.\n\nType DELETE to confirm.")
            }
        }
    }

    // MARK: - Account

    @ViewBuilder
    private var accountSection: some View {
        Section {
            HStack(spacing: FocusSpacing.md) {
                ZStack {
                    Circle()
                        .fill(FocusColor.accentBlue.opacity(0.12))
                        .frame(width: 40, height: 40)
                    Text(emailInitial)
                        .font(FocusFont.heading(16))
                        .foregroundStyle(FocusColor.accentBlue)
                }

                VStack(alignment: .leading, spacing: 2) {
                    Text("Account")
                        .font(FocusFont.body(14))
                        .foregroundStyle(FocusColor.textPrimary)
                    Text(viewModel.userEmail)
                        .font(FocusFont.caption(12))
                        .foregroundStyle(FocusColor.textMuted)
                }

                Spacer()
            }
            .listRowBackground(FocusColor.bgPrimary)
        } header: {
            Text("Account")
                .font(FocusFont.caption(11))
                .foregroundStyle(FocusColor.textMuted)
        }
    }

    // MARK: - Appearance

    @ViewBuilder
    private var appearanceSection: some View {
        Section {
            ForEach(AppearanceMode.allCases) { mode in
                appearanceOption(mode)
            }
        } header: {
            Text("Appearance")
                .font(FocusFont.caption(11))
                .foregroundStyle(FocusColor.textMuted)
        }
    }

    private func appearanceOption(_ mode: AppearanceMode) -> some View {
        let isSelected = appearance.mode == mode
        return Button {
            appearance.mode = mode
            viewModel.theme = mode.rawValue
            Task { await viewModel.saveTheme() }
        } label: {
            HStack(spacing: FocusSpacing.md) {
                Image(systemName: appearanceIcon(for: mode))
                    .font(.system(size: 14))
                    .foregroundStyle(
                        isSelected ? FocusColor.accentBlue : FocusColor.textMuted
                    )

                Text(mode.label)
                    .font(FocusFont.body(14))
                    .foregroundStyle(FocusColor.textPrimary)

                Spacer()

                if isSelected {
                    Image(systemName: "checkmark")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(FocusColor.accentBlue)
                }
            }
        }
        .listRowBackground(FocusColor.bgPrimary)
    }

    private func appearanceIcon(for mode: AppearanceMode) -> String {
        switch mode {
        case .light: "sun.max"
        case .dark: "moon"
        case .system: "circle.lefthalf.filled"
        }
    }

    // MARK: - Task Completion Behavior

    @ViewBuilder
    private var taskCompletionSection: some View {
        Section {
            completionOption(
                label: "Move to Done",
                value: "completed",
                icon: "checkmark.circle"
            )
            completionOption(
                label: "Delete Permanently",
                value: "delete",
                icon: "trash"
            )
        } header: {
            Text("Task Completion")
                .font(FocusFont.caption(11))
                .foregroundStyle(FocusColor.textMuted)
        }
    }

    private func completionOption(label: String, value: String, icon: String) -> some View {
        let isSelected = viewModel.taskCompletionBehavior == value
        return Button {
            viewModel.setTaskCompletionBehavior(value)
        } label: {
            HStack(spacing: FocusSpacing.md) {
                Image(systemName: icon)
                    .font(.system(size: 14))
                    .foregroundStyle(
                        isSelected ? FocusColor.accentBlue : FocusColor.textMuted
                    )

                Text(label)
                    .font(FocusFont.body(14))
                    .foregroundStyle(FocusColor.textPrimary)

                Spacer()

                if isSelected {
                    Image(systemName: "checkmark")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(FocusColor.accentBlue)
                }
            }
        }
        .listRowBackground(FocusColor.bgPrimary)
    }

    // MARK: - Groups

    @ViewBuilder
    private var groupsSection: some View {
        Section {
            ForEach(viewModel.groups) { group in
                groupRow(group)
            }

            HStack(spacing: FocusSpacing.sm) {
                TextField("New group name", text: $viewModel.newGroupName)
                    .font(FocusFont.body(14))
                    .foregroundStyle(FocusColor.textPrimary)
                    .textFieldStyle(.plain)
                    .onSubmit {
                        Task { await viewModel.addGroup() }
                    }

                Button {
                    Task { await viewModel.addGroup() }
                } label: {
                    Image(systemName: "plus.circle.fill")
                        .font(.system(size: 20))
                        .foregroundStyle(
                            viewModel.newGroupName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                ? FocusColor.textMuted.opacity(0.4)
                                : FocusColor.accentBlue
                        )
                }
                .disabled(viewModel.newGroupName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .listRowBackground(FocusColor.bgPrimary)
        } header: {
            Text("Groups")
                .font(FocusFont.caption(11))
                .foregroundStyle(FocusColor.textMuted)
        }
    }

    @ViewBuilder
    private func groupRow(_ group: FocusGroup) -> some View {
        if viewModel.editingGroupId == group.id {
            HStack(spacing: FocusSpacing.sm) {
                Circle()
                    .fill(FocusColor.groupColor(from: group.color))
                    .frame(width: 10, height: 10)

                TextField("Group name", text: $viewModel.editingGroupName)
                    .font(FocusFont.body(14))
                    .foregroundStyle(FocusColor.textPrimary)
                    .textFieldStyle(.plain)
                    .onSubmit {
                        Task {
                            await viewModel.renameGroup(
                                id: group.id,
                                newName: viewModel.editingGroupName
                            )
                        }
                    }

                Button("Save") {
                    Task {
                        await viewModel.renameGroup(
                            id: group.id,
                            newName: viewModel.editingGroupName
                        )
                    }
                }
                .font(FocusFont.caption(12))
                .fontWeight(.medium)
                .foregroundStyle(FocusColor.accentBlue)

                Button("Cancel") {
                    viewModel.editingGroupId = nil
                    viewModel.editingGroupName = ""
                }
                .font(FocusFont.caption(12))
                .foregroundStyle(FocusColor.textMuted)
            }
            .listRowBackground(FocusColor.bgPrimary)
        } else {
            HStack(spacing: FocusSpacing.md) {
                Circle()
                    .fill(FocusColor.groupColor(from: group.color))
                    .frame(width: 10, height: 10)

                Text(group.name)
                    .font(FocusFont.body(14))
                    .foregroundStyle(FocusColor.textPrimary)

                Spacer()

                if group.isDefault {
                    Text("Default")
                        .font(FocusFont.caption(11))
                        .foregroundStyle(FocusColor.textMuted)
                }
            }
            .contentShape(Rectangle())
            .onTapGesture {
                viewModel.editingGroupId = group.id
                viewModel.editingGroupName = group.name
            }
            .listRowBackground(FocusColor.bgPrimary)
            .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                Button(role: .destructive) {
                    Task { await viewModel.prepareDeleteGroup(id: group.id) }
                } label: {
                    Label("Delete", systemImage: "trash")
                }
            }
        }
    }

    // MARK: - About

    @ViewBuilder
    private var aboutSection: some View {
        Section {
            settingsRow(label: "Version", value: viewModel.appVersion)
            settingsRow(label: "Build", value: viewModel.buildNumber)
        } header: {
            Text("About")
                .font(FocusFont.caption(11))
                .foregroundStyle(FocusColor.textMuted)
        }
    }

    // MARK: - Danger Zone

    @ViewBuilder
    private var dangerSection: some View {
        Section {
            Button {
                viewModel.showSignOutConfirmation = true
            } label: {
                HStack(spacing: FocusSpacing.md) {
                    Image(systemName: "rectangle.portrait.and.arrow.right")
                        .font(.system(size: 14))
                        .foregroundStyle(FocusColor.accentRose)

                    Text("Sign Out")
                        .font(FocusFont.body(14))
                        .foregroundStyle(FocusColor.accentRose)

                    Spacer()
                }
            }
            .listRowBackground(FocusColor.bgPrimary)
            .accessibilityLabel("Sign out of your account")

            Button {
                viewModel.deleteAccountConfirmationText = ""
                viewModel.showDeleteAccountConfirmation = true
            } label: {
                HStack(spacing: FocusSpacing.md) {
                    Image(systemName: "trash")
                        .font(.system(size: 14))
                        .foregroundStyle(FocusColor.accentRose)

                    Text("Delete Account")
                        .font(FocusFont.body(14))
                        .foregroundStyle(FocusColor.accentRose)

                    Spacer()

                    if viewModel.isDeletingAccount {
                        ProgressView().scaleEffect(0.7)
                    }
                }
            }
            .disabled(viewModel.isDeletingAccount)
            .listRowBackground(FocusColor.bgPrimary)
            .accessibilityLabel("Permanently delete your account and all of your data")
        } header: {
            Text("")
        } footer: {
            Text("Deleting your account permanently removes your tasks, sub-steps and voice log entries. This cannot be undone.")
                .font(FocusFont.caption(11))
                .foregroundStyle(FocusColor.textMuted)
        }
    }

    // MARK: - Helpers

    private func settingsRow(label: String, value: String) -> some View {
        HStack {
            Text(label)
                .font(FocusFont.body(14))
                .foregroundStyle(FocusColor.textPrimary)
            Spacer()
            Text(value)
                .font(FocusFont.body(14))
                .foregroundStyle(FocusColor.textMuted)
        }
        .listRowBackground(FocusColor.bgPrimary)
    }

    private var emailInitial: String {
        let email = viewModel.userEmail
        guard let first = email.first else { return "?" }
        return String(first).uppercased()
    }
}
