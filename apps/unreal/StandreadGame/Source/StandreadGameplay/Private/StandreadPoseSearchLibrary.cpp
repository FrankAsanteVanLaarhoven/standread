#include "StandreadPoseSearchLibrary.h"
#include "Animation/AnimSequence.h"
#include "Animation/Skeleton.h"

#if WITH_EDITOR
#include "AssetRegistry/AssetRegistryModule.h"
#include "Misc/PackageName.h"
#include "PoseSearch/PoseSearchDatabase.h"
#include "PoseSearch/PoseSearchSchema.h"
#include "UObject/SavePackage.h"
#endif

int32 UStandreadPoseSearchLibrary::BuildLocomotionPoseSearchAssets(
    USkeleton* Skeleton,
    const TArray<UAnimSequence*>& Sequences,
    const FString& SchemaPackagePath,
    const FString& DatabasePackagePath
)
{
#if WITH_EDITOR
    if (!Skeleton)
    {
        UE_LOG(LogTemp, Error, TEXT("BuildLocomotionPoseSearchAssets: Skeleton is null"));
        return 0;
    }

    UPackage* SchemaPkg = CreatePackage(*SchemaPackagePath);
    if (!SchemaPkg) return 0;
    SchemaPkg->FullyLoad();

    const FName SchemaName = FPackageName::GetShortFName(SchemaPackagePath);
    UPoseSearchSchema* Schema = NewObject<UPoseSearchSchema>(SchemaPkg, SchemaName, RF_Public | RF_Standalone);
    if (!Schema) return 0;
    Schema->AddSkeleton(Skeleton);
    Schema->AddDefaultChannels();
    Schema->MarkPackageDirty();
    FAssetRegistryModule::AssetCreated(Schema);

    FSavePackageArgs SaveArgs;
    SaveArgs.TopLevelFlags = RF_Public | RF_Standalone;
    const FString SchemaFilename = FPackageName::LongPackageNameToFilename(SchemaPackagePath, FPackageName::GetAssetPackageExtension());
    if (!UPackage::SavePackage(SchemaPkg, Schema, *SchemaFilename, SaveArgs))
    {
        UE_LOG(LogTemp, Error, TEXT("STANDREAD_POSESEARCH_ERROR: failed to save schema %s"), *SchemaFilename);
        return 0;
    }

    UPackage* DbPkg = CreatePackage(*DatabasePackagePath);
    if (!DbPkg) return 0;
    DbPkg->FullyLoad();

    const FName DbName = FPackageName::GetShortFName(DatabasePackagePath);
    UPoseSearchDatabase* Db = NewObject<UPoseSearchDatabase>(DbPkg, DbName, RF_Public | RF_Standalone);
    if (!Db) return 0;
    Db->Schema = Schema;

    for (UAnimSequence* Seq : Sequences)
    {
        if (!Seq) continue;
        FPoseSearchDatabaseAnimationAsset Entry;
        Entry.AnimAsset = Seq;
        Db->AddAnimationAsset(Entry);
    }

    Db->MarkPackageDirty();
    FAssetRegistryModule::AssetCreated(Db);
    const FString DbFilename = FPackageName::LongPackageNameToFilename(DatabasePackagePath, FPackageName::GetAssetPackageExtension());
    if (!UPackage::SavePackage(DbPkg, Db, *DbFilename, SaveArgs))
    {
        UE_LOG(LogTemp, Error, TEXT("STANDREAD_POSESEARCH_ERROR: failed to save database %s"), *DbFilename);
        return 0;
    }

    UE_LOG(LogTemp, Log, TEXT("STANDREAD_POSESEARCH_BUILT: schema=%s db=%s assets=%d"),
        *SchemaPackagePath, *DatabasePackagePath, Db->GetNumAnimationAssets());
    return Db->GetNumAnimationAssets();
#else
    return 0;
#endif
}

