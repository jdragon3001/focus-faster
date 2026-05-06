import SwiftUI

struct GroupPicker: View {
    let groups: [FocusGroup]
    @Binding var selectedGroupId: UUID?

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: FocusSpacing.sm) {
                pill(name: "All", id: nil, color: FocusColor.accentBlue)

                ForEach(groups) { group in
                    pill(
                        name: group.name,
                        id: group.id,
                        color: FocusColor.groupColor(from: group.color)
                    )
                }
            }
            .padding(.horizontal, FocusSpacing.lg)
            .padding(.vertical, FocusSpacing.md)
        }
    }

    private func pill(name: String, id: UUID?, color: Color) -> some View {
        let isSelected = selectedGroupId == id
        return Button {
            selectedGroupId = id
        } label: {
            HStack(spacing: FocusSpacing.xs) {
                if id != nil {
                    Circle()
                        .fill(color)
                        .frame(width: 6, height: 6)
                }
                Text(name)
                    .font(FocusFont.caption())
                    .foregroundStyle(isSelected ? FocusColor.textOnAccent : color)
            }
            .padding(.horizontal, FocusSpacing.md)
            .padding(.vertical, FocusSpacing.sm)
            .background(isSelected ? color : color.opacity(0.12))
            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
        }
        .accessibilityLabel("Filter by group \(name)")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}
