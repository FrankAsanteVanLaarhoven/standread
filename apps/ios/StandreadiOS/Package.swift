// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "StandreadiOS",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "StandreadiOS", targets: ["StandreadiOS"]),
    ],
    targets: [
        .target(
            name: "StandreadiOS",
            path: "Sources/StandreadiOS"
        ),
        .testTarget(
            name: "StandreadiOSTests",
            dependencies: ["StandreadiOS"],
            path: "Tests/StandreadiOSTests"
        ),
    ]
)

