// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "PhotoMigrate",
    products: [
        .library(name: "PhotoMigrateCore", targets: ["PhotoMigrateCore"]),
    ],
    targets: [
        .target(name: "PhotoMigrateCore"),
        .testTarget(
            name: "PhotoMigrateCoreTests",
            dependencies: ["PhotoMigrateCore"]
        ),
    ]
)
