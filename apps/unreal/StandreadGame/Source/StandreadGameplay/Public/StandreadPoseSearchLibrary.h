#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "StandreadPoseSearchLibrary.generated.h"

class UAnimSequence;
class USkeleton;

/**
 * Editor-time C++ builder for UE 5.8.3 Pose Search (Motion Matching) schema & database assets.
 * Bypasses Slate picker dialogs when running unattended via UnrealEditor-Cmd Python scripts.
 */
UCLASS()
class STANDREADGAMEPLAY_API UStandreadPoseSearchLibrary : public UBlueprintFunctionLibrary
{
    GENERATED_BODY()

public:
    UFUNCTION(BlueprintCallable, Category = "Standread|MotionMatching")
    static int32 BuildLocomotionPoseSearchAssets(
        USkeleton* Skeleton,
        const TArray<UAnimSequence*>& Sequences,
        const FString& SchemaPackagePath,
        const FString& DatabasePackagePath
    );
};

