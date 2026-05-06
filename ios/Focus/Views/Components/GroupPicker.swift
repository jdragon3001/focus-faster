import SwiftUI

struct GroupPicker: View {
    let groups: [FocusGroup]
    @Binding var selectedGroupId: UUID?
    var allLabel: String = "All Groups"

    private var selectedGroup: FocusGroup? {
        groups.first { $0.id == selectedGroupId }
    }

    private var selectedColor: Color {
        if let group = selectedGroup {
            return FocusColor.groupColor(from: group.color)
        }
        return FocusColor.accentBlue
    }

    var body: some View {
        Menu {
            Button {
                selectedGroupId = nil
            } label: {
                if selectedGroupId == nil {
                    Label(allLabel, systemImage: "checkmark")
                } else {
                    Text(allLabel)
                }
            }

            Divider()

            ForEach(groups) { group in
                Button {
                    selectedGroupId = group.id
                } label: {
                    if selectedGroupId == group.id {
                        Label(group.name, systemImage: "checkmark")
                    } else {
                        Text(group.name)
                    }
                }
            }
        } label: {
            HStack(spacing: FocusSpacing.sm) {
                Circle()
                    .fill(selectedColor)
                    .frame(width: 7, height: 7)

                Text(selectedGroup?.name ?? allLabel)
                    .font(FocusFont.caption(13))
                    .foregroundStyle(FocusColor.textPrimary)

                Image(systemName: "chevron.up.chevron.down")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundStyle(FocusColor.textMuted)
            }
            .padding(.horizontal, FocusSpacing.md)
            .padding(.vertical, FocusSpacing.sm)
            .background(FocusColor.bgSecondary)
            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
        }
        .accessibilityLabel("Filter by group")
    }
}
